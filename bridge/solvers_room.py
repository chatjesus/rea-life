"""Broadband clap-decay estimates from the phone gateway's linear PCM format."""

from __future__ import annotations

import hashlib
import math
import os
import sys
import wave
from array import array
from dataclasses import dataclass
from statistics import fmean

from hud_canvas import AMBER, CYAN, GREEN, WHITE, HudCanvas

RATE = 48_000
MS = RATE // 1000


def _power_ms(path: str) -> tuple[list[float], int, bool]:
    """Mean squared pressure proxy. Combine channel powers, never signed amplitudes."""
    try:
        with wave.open(path, "rb") as wav:
            count, channels = wav.getnframes(), wav.getnchannels()
            if wav.getframerate() != RATE or wav.getsampwidth() != 2 or channels not in (1, 2):
                raise ValueError("Use a 48 kHz, 16-bit PCM WAV with one or two channels.")
            if count > 12 * RATE:
                raise ValueError("Trim to one isolated clap and its full decay (at most 12 s).")
            pcm = array("h")
            pcm.frombytes(wav.readframes(count))
            if len(pcm) != count * channels:
                raise ValueError("Unexpected end of PCM audio.")
    except (wave.Error, EOFError) as exc:
        raise ValueError("A PCM WAV or a .real bundle with a PCM WAV stream is required.") from exc
    if sys.byteorder != "little":
        pcm.byteswap()
    if count < 120 * MS:
        return [], channels, False
    width = channels * MS
    # Estimate each channel's DC bias from the quiet tail.
    tail = pcm[-min(count // 8, 100 * MS) * channels :]
    dc = [fmean(tail[c::channels]) for c in range(channels)]
    clipped = max(pcm) >= 32767 or min(pcm) <= -32768
    power = [
        sum((s - dc[j % channels]) ** 2 for j, s in enumerate(pcm[i : i + width])) / width
        for i in range(0, len(pcm) - width + 1, width)
    ]
    return power, channels, clipped


def _schroeder(power: list[float], noise: float) -> list[float]:
    # Stop where the last 5 ms block stands above the background. Subtract
    # stationary noise *before* reverse integration to avoid a duration bias.
    end = len(power)
    while end >= 5 and fmean(power[end - 5 : end]) <= 2 * noise:
        end -= 5
    energy = [0.0] * end
    total = 0.0
    for i in reversed(range(end)):
        total += power[i] - noise
        # Project noisy, non-monotone steps back onto a decaying envelope.
        energy[i] = max(total, energy[i + 1] if i + 1 < end else 0.0)
    if not energy or energy[0] <= 0:
        return []
    curve = []
    for e in energy:
        db = 10 * math.log10(max(e / energy[0], 1e-6))
        curve.append(db)
        if db <= -45:
            break
    return curve


@dataclass(frozen=True)
class Fit:
    seconds: float
    sensitivity: float
    start_ms: int
    end_ms: int
    slope: float
    intercept: float
    r2: float


def _fit(curve: list[float], power: list[float], noise: float, high: int, low: int) -> Fit | None:
    """Fit dB against elapsed milliseconds, then extrapolate to a 60 dB drop."""
    pts = [(t, y) for t, y in enumerate(curve) if low <= y <= high]
    if len(pts) < 8 or pts[0][1] - pts[-1][1] < 0.9 * (high - low):
        return None
    start, end = pts[0][0], pts[-1][0]
    # Allow 10 dB above the quiet tail or the ideal 16-bit quantization floor.
    if fmean(power[end - 3 : end + 4]) < 10 * max(noise, 1 / 12):
        return None
    center = (start + end) / 2
    mean = fmean(y for _, y in pts)
    slope = sum((t - center) * (y - mean) for t, y in pts) / sum((t - center) ** 2 for t, _ in pts)
    intercept = mean - slope * center
    residual = sum((y - intercept - slope * t) ** 2 for t, y in pts)
    r2 = 1 - residual / sum((y - mean) ** 2 for _, y in pts)
    if slope >= 0 or r2 < (0.90 if high == 0 else 0.97):
        return None
    seconds = -60 / (1000 * slope)
    # A clipped-off tail also reaches -25 dB, but immediately plunges to
    # silence. Require at least 6 dB worth of decay time in the next 10 dB.
    margin = next((t for t, y in enumerate(curve) if y <= low - 10), None)
    if margin is None or margin - end < 100 * seconds:
        return None
    # Convert 1 ms of timing resolution to an extrapolated 60 dB error.
    # Compare the fit to each half-window secant to expose curvature.
    delta = 0.060 / (high - low)
    middle = (start + end) // 2
    for a, b in ((start, middle), (middle, end)):
        drop = curve[a] - curve[b]
        if drop <= 0:
            return None
        delta = max(delta, abs(seconds - 0.060 * (b - a) / drop))
    if delta >= seconds:
        return None
    return Fit(seconds, delta, start, end, slope, intercept, r2)


def _plot(path: str, curve: list[float], rt: Fit | None, edt: Fit | None) -> str:
    canvas = HudCanvas.blank(800, 420)
    canvas.draw_text(26, 20, "ROOM DECAY  /  48 KHZ  /  BROADBAND", CYAN)
    scale = 688 / (len(curve) - 1)
    for db in range(0, -41, -10):
        y = 105 - 6 * db
        canvas.draw_text(21, y - 6, str(db), WHITE)
        canvas.draw_line(70, y, 758, y, (39, 65, 80), 1)
    for tick in range(5):
        t = round((len(curve) - 1) * tick / 4)
        x = round(70 + scale * t)
        canvas.draw_text(x - 12, 361, str(t), WHITE, 1)
    canvas.draw_text(68, 80, "DB", WHITE, 1)
    canvas.draw_text(70, 388, "TIME FROM ONSET (MS)", WHITE, 1)
    canvas.draw_text(605, 388, "INTEGRATED ENERGY", CYAN, 1)
    canvas.draw_polyline(
        [(70 + i * scale, 105 - 6 * y) for i, y in enumerate(curve) if y >= -40], CYAN, 3
    )
    for label, fit, color, x in (("RT60 T20", rt, AMBER, 26), ("EDT", edt, GREEN, 432)):
        value = "N/A"
        if fit:
            value = f"{fit.seconds:.3f} +/- {fit.sensitivity:.3f} S"
            for t in range(fit.start_ms, fit.end_ms + 1, max(1, round(10 / scale))):
                u = min(fit.end_ms, t + 5 / scale)
                canvas.draw_line(
                    70 + t * scale,
                    105 - 6 * (fit.slope * t + fit.intercept),
                    70 + u * scale,
                    105 - 6 * (fit.slope * u + fit.intercept),
                    color,
                    2,
                )
        canvas.draw_text(x, 51, f"{label}  {value}", color)
    return canvas.save(path)


def _guidance(rt: Fit, target: float | None) -> dict:
    if target is None:
        text = (
            "Compare several positions against a use-specific target. For excessive "
            "speech reflections, try temporary absorption and repeat the measurement."
        )
    elif rt.seconds - rt.sensitivity > target:
        text = "Above target. Try soft furnishings or absorptive panels and repeat the measurement."
    elif rt.seconds + rt.sensitivity < target:
        text = "Below target. Try reducing removable absorption before adding more treatment."
    else:
        text = "Within fit sensitivity of the target. Repeat at several positions before changes."
    return {"epistemic_tier": "inferred", "target_rt60_s": target, "guidance": text}


def run_measure_room_rt60(target: dict, params: dict, out_dir: str) -> dict:
    path = target.get("audio_path")
    if not path:
        raise ValueError("Room decay requires a local WAV or a .real bundle containing audio.")
    power, channels, clipped = _power_ms(path)
    result = {
        "signal_status": "insufficient_signal",
        "sample_rate_hz": RATE,
        "channels": channels,
        "rt60_s": None,
        "edt_s": None,
        "room_treatment": None,
    }
    evidence = {
        "result": result,
        "measurements": [],
        "raw_series": [],
        "unknowns": [],
        "limitations": [
            "Single-clap estimate. Source duration, mic processing and position affect decay.",
            "Assumes steady noise in the final eighth (up to 100 ms). Broadband only.",
            "Fit sensitivity only. Repeat at several locations to assess room variability.",
        ],
    }
    if clipped:
        evidence["unknowns"].append("Clipped PCM. Lower the gain and repeat the capture.")
        return evidence
    peak = max(power, default=0.0)
    if not peak:
        evidence["unknowns"].append("Need one impulse and a quiet tail (at least 120 ms total).")
        return evidence
    noise = fmean(power[-min(len(power) // 8, 100) :])
    onset = next(i for i, p in enumerate(power) if p >= 0.02 * peak)
    active = power[onset:]
    curve = _schroeder(active, noise)
    rt = _fit(curve, active, noise, -5, -25)
    edt = _fit(curve, active, noise, 0, -10)
    fits = (("rt60_s", rt, "T20 (-5 to -25 dB)"), ("edt_s", edt, "EDT (0 to -10 dB)"))
    for _, fit, band in fits:
        if not fit:
            evidence["unknowns"].append(
                f"{band} lacks sustained decay. Record one isolated clap with a quiet tail."
            )
    if not (rt or edt):
        return evidence
    digest = hashlib.sha256(repr((curve, rt, edt)).encode()).hexdigest()[:16]
    hud = _plot(os.path.join(out_dir, f"room_decay_{digest}.png"), curve, rt, edt)
    result["signal_status"] = "ok" if rt and edt else "partial"
    result["onset_s"] = onset / 1000
    if rt:
        result["room_treatment"] = _guidance(rt, params.get("target_rt60_s"))
    for key, fit, band in fits:
        if not fit:
            continue
        result[key] = round(fit.seconds, 6)
        result[key.removesuffix("_s") + "_fit_r2"] = round(fit.r2, 6)
        evidence["measurements"].append(
            {
                "id": "m_" + key,
                "epistemic_tier": "derived",
                "quantity": "reverberation_time" if key == "rt60_s" else "early_decay_time",
                "value": result[key],
                "unit": "s",
                "uncertainty": {
                    "plus_minus": round(fit.sensitivity, 6),
                    "confidence_level": None,
                    "basis": (
                        f"Schroeder {band} regression. Larger of 1 ms timing resolution "
                        "and the change from using either half-window secant."
                    ),
                },
                "temporal_anchor": {
                    "start_pts_sec": (onset + fit.start_ms) / 1000,
                    "end_pts_sec": (onset + fit.end_ms) / 1000,
                    "frame_range": None,
                },
                "visual_proof_path": hud,
            }
        )
    evidence["raw_series"] = [
        {"elapsed_ms": t, "decay_db": round(y, 5)} for t, y in enumerate(curve) if y >= -45
    ]
    return evidence
