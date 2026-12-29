"""Slanted-edge spatial frequency response on the native image grid."""

from __future__ import annotations

import math
import os
from statistics import fmean
from typing import Any, Dict, List, NamedTuple, Optional, Sequence, Tuple

from dsp import fft_radix2
from hud_canvas import AMBER, CYAN, GREEN, RED, WHITE, HudCanvas
from media_io import extract_rgb_frame

SAMPLES_PER_PIXEL = 4
RADIUS = 16
BINS = 2 * RADIUS * SAMPLES_PER_PIXEL
FFT_SIZE = 1024
FREQ_STEP = SAMPLES_PER_PIXEL / FFT_SIZE
LUMA = (0.2126, 0.7152, 0.0722)


class InsufficientEdge(ValueError):
    """The crop cannot support a measurement."""


class EdgeFit(NamedTuple):
    vertical: bool
    intercept: float
    slope: float
    rows: List[int]


def _linear(value: float) -> float:
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def _midpoint(values: Sequence[float]) -> float:
    # Normalize the two plateaus separately for each channel. A change in
    # channel gain or black level must not move the crossing.
    start, end = fmean(values[:8]), fmean(values[-8:])
    if abs(end - start) < 0.1:
        raise InsufficientEdge("Use a higher-contrast neutral edge.")
    mid = (start + end) / 2
    rising = end > start
    for i in range(1, len(values)):
        if (values[i] > mid) == rising and (values[i - 1] > mid) != rising:
            return i - 1 + (mid - values[i - 1]) / (values[i] - values[i - 1])
    raise InsufficientEdge("No half-height crossing.")


def _fit_edge(w: int, h: int, rgb: bytearray, lut: List[float]) -> EdgeFit:
    """Fit u = intercept + slope * v, scanning across the short axis of the edge."""
    if min(w, h) < 64:
        raise InsufficientEdge("Use at least 64 pixels on each axis.")
    # Green is the reference for both geometry and lateral color.
    def green(x: int, y: int) -> float:
        return lut[rgb[(y * w + x) * 3 + 1]]

    dx = fmean(green(w - 1, y) - green(0, y) for y in range(h))
    dy = fmean(green(x, h - 1) - green(x, 0) for x in range(w))
    vertical = abs(dx) >= abs(dy)
    width, height = (w, h) if vertical else (h, w)
    points = []
    for v in range(height):
        row = [green(u, v) if vertical else green(v, u) for u in range(width)]
        try:
            center = _midpoint(row)
        except InsufficientEdge:
            continue
        if min(center, width - 1 - center) < RADIUS + 1:
            continue
        # Reject stripes/textured backgrounds instead of fitting one of many edges.
        start, end = fmean(row[:8]), fmean(row[-8:])
        tolerance = 0.2 * abs(end - start)
        if any(abs(z - start) > tolerance for z in row[:int(center) - 8]):
            continue
        if any(abs(z - end) > tolerance for z in row[int(center) + 9:]):
            continue
        points.append((v, center))
    if len(points) < 0.9 * height:
        raise InsufficientEdge("Center a single straight, high-contrast edge with flat margins.")
    y0 = fmean(y for y, _ in points)
    x0 = fmean(x for _, x in points)
    slope = sum((y - y0) * (x - x0) for y, x in points) / sum((y - y0) ** 2 for y, _ in points)
    intercept = x0 - slope * y0
    if not 2 <= abs(math.degrees(math.atan(slope))) <= 12:
        raise InsufficientEdge("Tilt the edge 2 to 12 degrees from vertical or horizontal.")
    residual = math.sqrt(fmean((x - intercept - slope * y) ** 2 for y, x in points))
    last = intercept + slope * (height - 1)
    margin = min(intercept, last, width - 1 - intercept, width - 1 - last)
    if residual > 0.35 or margin < RADIUS + 1:
        raise InsufficientEdge("Use a straighter edge with at least 18 pixels of margin.")
    return EdgeFit(vertical, intercept, slope, [v for v, _ in points])


def _esf(
    rgb: bytearray, w: int, lut: List[float], fit: EdgeFit, rows: Sequence[int]
) -> List[List[float]]:
    """Project pixel centers onto the fitted normal and accumulate 4x edge profiles."""
    vertical, intercept, slope, _ = fit
    norm = math.hypot(1, slope)
    counts = [0] * BINS
    positions = [0.0] * BINS
    sums = [[0.0] * BINS for _ in range(3)]
    for v in rows:
        center = intercept + slope * v
        for u in range(math.ceil(center - RADIUS * norm), math.ceil(center + RADIUS * norm)):
            distance = ((u - center) / norm + RADIUS) * SAMPLES_PER_PIXEL
            i = math.floor(distance)
            if 0 <= i < BINS:
                p = 3 * (v * w + u if vertical else u * w + v)
                counts[i] += 1
                positions[i] += distance
                for c in range(3):
                    sums[c][i] += lut[rgb[p + c]]
    if min(counts) == 0:
        raise InsufficientEdge("Too few subpixel phases. Change the slant or use a longer edge.")
    # At simple slopes (e.g. 1/8), samples can bunch up near a bin wall.
    # Interpolate from the actual centroids onto the uniform FFT grid.
    x = [p / n for p, n in zip(positions, counts)]
    profiles = []
    for channel in sums:
        y = [s / n for s, n in zip(channel, counts)]
        row = [y[0]]
        for i in range(1, BINS - 1):
            j = i - 1 if i + 0.5 < x[i] else i
            t = (i + 0.5 - x[j]) / (x[j + 1] - x[j])
            row.append(y[j] + t * (y[j + 1] - y[j]))
        row.append(y[-1])
        profiles.append(row)
    return profiles


def _mtf(esf: List[float]) -> Tuple[List[float], Optional[float]]:
    # Central difference, with a cosine taper on the outer half of the LSF.
    lsf = []
    for i in range(1, len(esf) - 1):
        radius = abs(2 * (i + 0.5) / len(esf) - 1)
        window = 1.0 if radius <= 0.5 else 0.5 * (1 - math.cos(2 * math.pi * radius))
        lsf.append((esf[i + 1] - esf[i - 1]) * window / 2)
    spectrum = fft_radix2(lsf + [0j] * (FFT_SIZE - len(lsf)))
    dc = abs(spectrum[0])
    if dc < 0.1:
        raise InsufficientEdge("Insufficient luminance contrast.")
    curve = [1.0]
    crossing = None
    for k in range(1, FFT_SIZE // (2 * SAMPLES_PER_PIXEL) + 1):
        # Undo the central difference response sin(omega)/omega.
        omega = 2 * math.pi * k / FFT_SIZE
        value = abs(spectrum[k]) / dc * omega / math.sin(omega)
        if crossing is None and curve[-1] > 0.5 >= value:
            crossing = (k - 1 + (curve[-1] - 0.5) / (curve[-1] - value)) * FREQ_STEP
        curve.append(value)
    return curve, crossing


def _metrics(profiles: List[List[float]]) -> Tuple[List[float], Optional[float], float, float]:
    for row in profiles:
        start, end = fmean(row[:8]), fmean(row[-8:])
        if abs(end - start) < 0.1:
            raise InsufficientEdge("Use a higher-contrast neutral edge.")
        # A second edge, even in only one channel, invalidates the color offsets.
        peak = 0.0
        for z in row:
            level = (z - start) / (end - start)
            if peak - level > 0.3:
                raise InsufficientEdge("Use one edge without adjacent stripes or color bands.")
            peak = max(peak, level)
    r, g, b = (_midpoint(row) / SAMPLES_PER_PIXEL for row in profiles)
    luminance = [sum(v * weight for v, weight in zip(pixel, LUMA)) for pixel in zip(*profiles)]
    curve, mtf50 = _mtf(luminance)
    return curve, mtf50, r - g, b - g


def _draw_hud(
    path: str, curve: List[float], profiles: List[List[float]], mtf50: Optional[float],
    red: float, blue: float, axis: str
) -> str:
    hud = HudCanvas.blank(824, 356)
    grid, azure = (49, 75, 92), (91, 155, 255)
    hud.draw_text(24, 20, "REAL / SLANTED EDGE", CYAN, 2)
    hud.draw_text(480, 20, "NORMALIZED RGB EDGE", WHITE, 2)
    hud.draw_text(24, 53, "LUMINANCE MTF", WHITE, 1)
    hud.draw_text(480, 53, f"POSITIVE NORMAL TOWARD {axis}", WHITE, 1)
    for x, width in ((52, 370), (480, 320)):
        for y in (85, 135, 185, 235, 285):
            hud.draw_line(x, y, x + width, y, grid, 1)
        for i in range(5):
            u = x + i * width / 4
            hud.draw_line(u, 85, u, 285, grid, 1)
    for y, label in ((85, "1.0"), (185, "0.5"), (285, "0.0")):
        hud.draw_text(24, y - 3, label, WHITE, 1)
    hud.draw_text(52, 296, "0", WHITE, 1)
    hud.draw_text(338, 296, "0.5 CYCLES/PX", WHITE, 1)
    hud.draw_polyline([(52 + i * 740 * FREQ_STEP, 285 - 200 * min(v, 1.05))
                       for i, v in enumerate(curve)], CYAN, 2)
    label = "NO MTF50 UP TO 0.5 C/PX"
    if mtf50 is not None:
        x = 52 + 740 * mtf50
        hud.draw_line(x, 185, x, 285, AMBER, 1)
        hud.draw_node(x, 185, 5, AMBER)
        label = f"MTF50  {mtf50:.4f} CYCLES/PX"
    hud.draw_text(24, 322, label, CYAN, 2)
    for row, color in zip(profiles, (RED, GREEN, azure)):
        a, b = fmean(row[:8]), fmean(row[-8:])
        band = row[BINS // 2 - 16:BINS // 2 + 16]
        hud.draw_polyline([(485 + i * 10, 285 - 200 * max(0, min(1, (z - a) / (b - a))))
                           for i, z in enumerate(band)], color, 2)
    hud.draw_text(480, 296, "-4 PX", WHITE, 1)
    hud.draw_text(770, 296, "+4 PX", WHITE, 1)
    hud.draw_text(480, 322, f"R-G {red:+.2f} PX", RED, 2)
    hud.draw_text(652, 322, f"B-G {blue:+.2f} PX", azure, 2)
    return hud.save(path)


def run_measure_lens_mtf50(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    src = target.get("image_path") or target.get("video_path") or target["resolved_path"]
    transfer = params.get("transfer", "srgb")
    if transfer not in ("linear", "srgb"):
        raise ValueError("Expected srgb or linear input.")
    w, h, rgb = extract_rgb_frame(src, max_dim=512, native_crop=True)
    lut = [_linear(v / 255) if transfer == "srgb" else v / 255 for v in range(256)]
    result = {
        "transfer": transfer,
        "crop_size_px": [w, h],
        "mtf50_cycles_per_pixel": None,
        "red_minus_green_px": None,
        "blue_minus_green_px": None,
    }
    try:
        fit = _fit_edge(w, h, rgb, lut)
        vertical, _, slope, rows = fit
        profiles = _esf(rgb, w, lut, fit, rows)
        curve, mtf50, red, blue = _metrics(profiles)
        # Compare disjoint halves on the same fitted axis. This quantifies
        # within-crop variation, not calibration or a confidence interval.
        split = len(rows) // 2
        halves = [_metrics(_esf(rgb, w, lut, fit, half)) for half in (rows[:split], rows[split:])]
    except InsufficientEdge as exc:
        return {
            "result": {**result, "signal_status": "insufficient_edge", "reason": str(exc)},
            "measurements": [],
            "raw_series": [],
            "limitations": [str(exc)],
            "unknowns": ["MTF50 and channel shifts are unmeasured."],
        }

    axis = "right" if vertical else "down"
    hud = _draw_hud(os.path.join(out_dir, "lens_mtf50_hud.png"), curve, profiles, mtf50, red, blue, axis)
    result.update({
        "signal_status": "measured" if mtf50 is not None else "no_crossing_to_nyquist",
        "edge_orientation": "near_vertical" if vertical else "near_horizontal",
        "edge_slant_degrees": round(math.degrees(math.atan(slope)), 4),
        "positive_normal": axis,
        "annotated_hud_png": hud,
    })
    measurements = []
    for index, (key, value, unit, resolution) in enumerate((
        ("mtf50_cycles_per_pixel", mtf50, "cycles/pixel", FREQ_STEP),
        ("red_minus_green_px", red, "px", 1 / SAMPLES_PER_PIXEL),
        ("blue_minus_green_px", blue, "px", 1 / SAMPLES_PER_PIXEL),
    ), start=1):
        left, right = (half[index] for half in halves)
        uncertainty = None
        basis = "The 50% crossing is absent in the full crop or a half crop."
        if value is not None and left is not None and right is not None:
            uncertainty = round(max(resolution / 2, abs(left - right) / 2), 6)
            basis = "Half the difference between edge halves, floored at half a sampling bin."
        result[key] = round(value, 6) if value is not None else None
        measurements.append({
            "id": "m_" + key,
            "epistemic_tier": "derived",
            "quantity": key,
            "value": result[key],
            "unit": unit,
            "uncertainty": {"plus_minus": uncertainty, "basis": basis},
            "temporal_anchor": None,
            "visual_proof_path": hud,
        })
    return {
        "result": result,
        "measurements": measurements,
        "raw_series": [{"cycles_per_pixel": i * FREQ_STEP, "mtf": round(v, 6)}
                       for i, v in enumerate(curve)],
        "limitations": [
            "This is an image-system estimate. Chart blur, focus, processing and tone response affect it.",
            "Use an unclipped neutral edge. Color shifts are projections on the edge normal only.",
            "Uncertainty describes sampling and repeatability within the crop, excluding systematic bias.",
        ],
        "unknowns": ["Isolated lens response and longitudinal chromatic aberration."],
    }
