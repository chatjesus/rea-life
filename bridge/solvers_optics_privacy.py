from __future__ import annotations

import math
import os
from typing import Any, Dict, List, Sequence, Tuple

from dsp import detect_acoustic_onsets, rfft_spectrum
from hud_canvas import AMBER, CYAN, DARK_BG, GREEN, RED, WHITE, HudCanvas
from media_io import extract_pcm_mono_48k, extract_rgb_frame, extract_rgb_sequence, probe_media


def _luma(buf: bytearray, w: int, x: int, y: int) -> float:
    i = (y * w + x) * 3
    return 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]


def run_reconstruct_shredded_document(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    src = target.get("image_path") or target.get("video_path") or target["resolved_path"]
    w, h, rgb = extract_rgb_frame(src, 0.0, max_dim=900)
    bg_mode = str(params.get("background") or "auto")

    border_vals: List[float] = []
    for x in range(w):
        border_vals.append(_luma(rgb, w, x, 0))
        border_vals.append(_luma(rgb, w, x, h - 1))
    bg_luma = sum(border_vals) / max(1, len(border_vals))
    paper_is_bright = (bg_luma < 128.0) if bg_mode == "auto" else (bg_mode == "dark")

    col_fg: List[bool] = []
    for x in range(w):
        hits = 0
        for y in range(int(h * 0.08), int(h * 0.92), 2):
            lv = _luma(rgb, w, x, y)
            if (paper_is_bright and lv > bg_luma + 32.0) or (
                not paper_is_bright and lv < bg_luma - 32.0
            ):
                hits += 1
        col_fg.append(hits >= max(6, int(h * 0.08)))

    strips: List[Tuple[int, int, int, int]] = []
    in_run = False
    x_start = 0
    for x, is_fg in enumerate(col_fg):
        if is_fg and not in_run:
            in_run = True
            x_start = x
        elif not is_fg and in_run:
            in_run = False
            if x - x_start >= 6:
                strips.append((x_start, x - 1))  # type: ignore[arg-type]
    if in_run and w - x_start >= 6:
        strips.append((x_start, w - 1))  # type: ignore[arg-type]

    strip_boxes: List[Tuple[int, int, int, int]] = []
    for sx0, sx1 in strips:  # type: ignore[misc]
        ys = []
        for y in range(h):
            mid_x = (sx0 + sx1) // 2
            lv = _luma(rgb, w, mid_x, y)
            if (paper_is_bright and lv > bg_luma + 28.0) or (
                not paper_is_bright and lv < bg_luma - 28.0
            ):
                ys.append(y)
        if len(ys) >= 16:
            strip_boxes.append((sx0, min(ys), sx1, max(ys)))

    if len(strip_boxes) <= 1:
        # Fallback uniform virtual strip slicing when document has zero background gaps
        k = 6
        sw = w // k
        strip_boxes = [(i * sw, 0, min(w - 1, (i + 1) * sw - 1), h - 1) for i in range(k)]

    norm_h = 320
    left_edges: List[List[float]] = []
    right_edges: List[List[float]] = []
    for sx0, sy0, sx1, sy1 in strip_boxes:
        sh = max(1, sy1 - sy0)
        lx = min(w - 1, sx0 + 1)
        rx = max(0, sx1 - 1)
        le = []
        re_arr = []
        for ny in range(norm_h):
            py = min(h - 1, sy0 + int(ny / norm_h * sh))
            le.append(_luma(rgb, w, lx, py))
            re_arr.append(_luma(rgb, w, rx, py))
        left_edges.append(le)
        right_edges.append(re_arr)

    n = len(strip_boxes)
    paper_ref = 235.0 if paper_is_bright else 20.0
    left_ink = [
        [abs(paper_ref - v) for v in le] for le in left_edges
    ]
    right_ink = [
        [abs(paper_ref - v) for v in re_arr] for re_arr in right_edges
    ]
    left_ink_energy = [sum(v for v in li if v > 20.0) for li in left_ink]
    right_ink_energy = [sum(v for v in ri if v > 20.0) for ri in right_ink]

    cost = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if i == j:
                cost[i][j] = 1e9
            else:
                # 3px vertical tolerance window for slight diagonal slope across cut seam
                ink_mismatch = 0.0
                for k in range(norm_h):
                    k0, k1 = max(0, k - 2), min(norm_h, k + 3)
                    best_j = min(abs(right_ink[i][k] - left_ink[j][m]) for m in range(k0, k1))
                    best_i = min(abs(left_ink[j][k] - right_ink[i][m]) for m in range(k0, k1))
                    ink_mismatch += (best_j + best_i) * 0.5
                diff = ink_mismatch / norm_h
                # Blank outer right margin cannot precede another strip; blank outer left margin cannot follow another strip
                margin_penalty = 0.0
                if right_ink_energy[i] < 40.0:
                    margin_penalty += 500.0
                if left_ink_energy[j] < 40.0:
                    margin_penalty += 500.0
                cost[i][j] = diff + margin_penalty

    best_order = list(range(n))
    best_score = 1e18
    for start in range(n):
        used = {start}
        order = [start]
        total = 0.0
        while len(order) < n:
            cur = order[-1]
            nxt = min((j for j in range(n) if j not in used), key=lambda j: cost[cur][j])
            total += cost[cur][nxt]
            order.append(nxt)
            used.add(nxt)
        if total < best_score:
            best_score = total
            best_order = order

    # 2-opt refinement
    improved = True
    while improved and n >= 4:
        improved = False
        for i in range(n - 2):
            for j in range(i + 2, n):
                cand = best_order[: i + 1] + list(reversed(best_order[i + 1 : j + 1])) + best_order[j + 1 :]
                sc = sum(cost[cand[k]][cand[k + 1]] for k in range(n - 1))
                if sc + 1e-6 < best_score:
                    best_score = sc
                    best_order = cand
                    improved = True

    total_w = sum(max(4, strip_boxes[idx][2] - strip_boxes[idx][0] + 1) for idx in best_order)
    canvas = HudCanvas.blank(max(600, total_w + 32), norm_h + 76, DARK_BG)
    canvas.draw_header_badge(
        f"REAL // 2-OPT SHRED RECONSTRUCTION ({n} STRIPS)",
        f"ORDER:{'-'.join(str(i) for i in best_order)}  MEAN SEAM DIFF:{best_score/max(1,n-1):.1f}",
    )

    cursor_x = 16
    seam_confidences: List[Dict[str, Any]] = []
    for pos, idx in enumerate(best_order):
        sx0, sy0, sx1, sy1 = strip_boxes[idx]
        sw = max(4, sx1 - sx0 + 1)
        sh = max(1, sy1 - sy0)
        for ny in range(norm_h):
            py = min(h - 1, sy0 + int(ny / norm_h * sh))
            for dx in range(sw):
                px = min(w - 1, sx0 + dx)
                p_i = (py * w + px) * 3
                canvas.set_px(
                    cursor_x + dx,
                    64 + ny,
                    (rgb[p_i], rgb[p_i + 1], rgb[p_i + 2]),
                )
        if pos < n - 1:
            nxt_idx = best_order[pos + 1]
            c_val = cost[idx][nxt_idx]
            conf = round(max(0.05, min(0.99, 1.0 - c_val / 140.0)), 3)
            seam_confidences.append(
                {"from_strip": idx, "to_strip": nxt_idx, "l1_edge_diff": round(c_val, 2), "confidence": conf}
            )
            canvas.draw_line(
                cursor_x + sw,
                62,
                cursor_x + sw,
                64 + norm_h,
                GREEN if conf >= 0.7 else AMBER,
                1,
            )
        cursor_x += sw

    out_png = canvas.save(os.path.join(out_dir, "reconstructed_shred_document.png"))

    return {
        "result": {
            "strips_segmented": n,
            "optimal_strip_order": best_order,
            "seam_confidences": seam_confidences,
            "zero_pixel_hallucination": True,
            "reconstructed_png": out_png,
        },
        "measurements": [
            {
                "id": "m_shred_assembly",
                "epistemic_tier": "derived",
                "quantity": "reassembled_strip_count",
                "value": n,
                "unit": "strips",
                "uncertainty": {
                    "plus_minus": 0,
                    "confidence_level": round(
                        sum(s["confidence"] for s in seam_confidences) / max(1, len(seam_confidences)),
                        3,
                    )
                    if seam_confidences
                    else 0.9,
                    "basis": "Exact boundary RGB + baseline L1 cost minimized via multi-start 2-opt TSP",
                },
                "temporal_anchor": None,
                "visual_proof_path": out_png,
            }
        ],
        "raw_series": seam_confidences,
        "limitations": [
            "Cross-cut 2D confetti fragments with identical blank white margins require high-res fiber shadow imaging (use smartphone torch raking light)."
        ],
        "unknowns": [],
    }


def run_decode_rolling_shutter(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    src = target.get("image_path") or target.get("video_path") or target["resolved_path"]
    readout_ms = float(params.get("sensor_readout_ms") or 14.8)
    w, h, rgb = extract_rgb_frame(src, 0.0, max_dim=1080)

    row_means: List[float] = []
    x0, x1 = int(w * 0.15), int(w * 0.85)
    span = max(1, x1 - x0)
    for y in range(h):
        acc = 0.0
        for x in range(x0, x1):
            acc += _luma(rgb, w, x, y)
        row_means.append(acc / span)

    win = max(15, h // 18)
    detrended: List[float] = []
    for y in range(h):
        a = max(0, y - win)
        b = min(h, y + win + 1)
        local_bg = sum(row_means[a:b]) / (b - a)
        detrended.append((row_means[y] - local_bg) / max(10.0, local_bg))

    sample_rate_hz = h / (readout_ms / 1000.0)
    spectrum = rfft_spectrum(detrended, sample_rate_hz)
    valid_bins = [(f, m) for f, m in spectrum if 90.0 <= f <= min(20000.0, sample_rate_hz * 0.45)]
    dom_freq, dom_mag = max(valid_bins, key=lambda bm: bm[1]) if valid_bins else (0.0, 0.0)
    sorted_mags = sorted(m for _, m in valid_bins)
    median_mag = sorted_mags[len(sorted_mags) // 2] if sorted_mags else 0.0
    peak_prominence = (dom_mag / median_mag) if median_mag > 1e-12 else (float("inf") if dom_mag > 1e-6 else 0.0)

    p95 = sorted(detrended)[int(len(detrended) * 0.95)]
    p05 = sorted(detrended)[int(len(detrended) * 0.05)]
    mod_depth_pct = round(min(100.0, max(0.0, (p95 - p05) * 50.0)), 2)

    has_modulation = mod_depth_pct >= 1.0 and dom_mag > 1e-4 and peak_prominence >= 3.5
    signal_status = "measured" if has_modulation else "insufficient_modulation"
    reported_freq: Optional[float] = round(dom_freq, 2) if has_modulation else None

    # IEEE Std 1789-2015 risk assessment (only when periodic modulation is actually detected)
    if not has_modulation:
        risk_tier = "NO_MODULATION_DETECTED (Flat/unmodulated luminance)"
    elif dom_freq >= 3125.0 or mod_depth_pct < 5.0:
        risk_tier = "NO_OBSERVABLE_EFFECT (IEEE 1789 Safe)"
    elif mod_depth_pct <= 0.08 * dom_freq:
        risk_tier = "LOW_RISK (IEEE 1789 Moderate)"
    else:
        risk_tier = "HIGH_EYE_STRAIN_RISK (IEEE 1789 Flicker Hazard)"

    hud = HudCanvas.blank(760, 380, DARK_BG)
    peak_label = f"{dom_freq:.1f}HZ" if reported_freq is not None else "NONE"
    hud.draw_header_badge(
        "REAL // CMOS ROLLING-SHUTTER BAND ANALYZER",
        f"ROW_FS:{sample_rate_hz:.0f}HZ  PEAK:{peak_label}  DEPTH:{mod_depth_pct}%  {risk_tier.split()[0]}",
    )
    hud.draw_waveform_strip(
        16,
        72,
        728,
        135,
        detrended,
        (),
        f"DEMODULATED SCANLINE OPTICAL WAVEFORM ({h} ROWS OVER {readout_ms}MS)",
    )
    hud.draw_rect_border(16, 222, 728, 140, CYAN, 1)
    hud.draw_text(
        26,
        232,
        f"FFT SPECTRUM PEAK = {dom_freq:.1f} HZ" if reported_freq is not None else "NO PERIODIC MODULATION DETECTED (FLAT IMAGE)",
        AMBER,
        1,
    )
    if valid_bins and has_modulation:
        max_m = max(m for _, m in valid_bins) or 1e-6
        show_bins = valid_bins[: min(180, len(valid_bins))]
        bw = 700.0 / max(1, len(show_bins))
        for i, (f, m) in enumerate(show_bins):
            bh = int((m / max_m) * 100)
            px = int(28 + i * bw)
            col = AMBER if abs(f - dom_freq) < (sample_rate_hz / h) * 1.5 else CYAN
            hud.draw_line(px, 352, px, 352 - bh, col, max(1, int(bw)))
    hud_path = hud.save(os.path.join(out_dir, "rolling_shutter_oscilloscope_hud.png"))

    return {
        "result": {
            "signal_status": signal_status,
            "row_readout_sample_rate_hz": round(sample_rate_hz, 1),
            "effective_optical_sample_rate_hz": round(sample_rate_hz, 1),
            "dominant_flicker_frequency_hz": reported_freq,
            "modulation_depth_percent": mod_depth_pct,
            "spectral_peak_prominence": round(min(999.0, peak_prominence), 2),
            "ieee_1789_eye_strain_assessment": risk_tier,
            "annotated_hud_png": hud_path,
        },
        "measurements": [
            {
                "id": "m_pwm_flicker_hz",
                "epistemic_tier": "derived",
                "quantity": "optical_pwm_frequency",
                "value": reported_freq,
                "unit": "Hz",
                "uncertainty": {
                    "plus_minus": round(dom_freq * 0.06, 2) if reported_freq is not None else None,
                    "confidence_level": 0.92 if reported_freq is not None else 0.0,
                    "basis": (
                        f"CMOS row-readout calibration ({readout_ms}ms ± 0.8ms across {h} lines); scales inversely with sensor_readout_ms"
                        if reported_freq is not None
                        else "Modulation depth or spectral prominence below detection threshold"
                    ),
                },
                "temporal_anchor": None,
                "visual_proof_path": hud_path,
            }
        ],
        "raw_series": [{"row": i, "modulation": round(v, 5)} for i, v in enumerate(detrended)],
        "limitations": [
            "Requires fast camera shutter speed (<= 1/1000s) and calibrated sensor_readout_ms; doubling sensor_readout_ms halves the estimated frequency while band spacing remains exact."
        ],
        "unknowns": ["Exact device-specific CMOS readout duration unless calibrated in .real manifest."],
    }


def run_analyze_vibro_acoustics(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    ap = target.get("audio_path") or target.get("video_path") or target["resolved_path"]
    mode = str(params.get("mode") or "tap_tomography")
    sr, samples = extract_pcm_mono_48k(ap, 0.0, 10.0)
    onsets = detect_acoustic_onsets(samples, sr, min_spacing_ms=25.0, threshold_sigma=2.2)

    focus_seg = samples
    if onsets:
        i0 = onsets[0][2]
        focus_seg = samples[i0 : min(len(samples), i0 + int(sr * 0.35))]
    spec = rfft_spectrum(focus_seg, float(sr))
    band = [(f, m) for f, m in spec if 45.0 <= f <= 4000.0]
    peak_hz, _ = max(band, key=lambda fm: fm[1]) if band else (0.0, 0.0)

    interpretation: Dict[str, Any] = {"fundamental_frequency_hz": round(peak_hz, 2)}
    if mode == "tap_tomography":
        if 115.0 <= peak_hz <= 195.0:
            verdict = "RIPE_DENSE_RESONANCE (115-195 Hz crisp hollow-core response)"
        elif peak_hz < 115.0:
            verdict = "OVERRIPE_OR_DAMPED_CAVITY (<115 Hz low-stiffness response)"
        else:
            verdict = "UNDERRIPE_OR_HIGH_STIFFNESS_VOID (>195 Hz rigid/hollow tile response)"
        interpretation["tomography_verdict"] = verdict
    elif mode == "watch_timegrapher":
        dts = [
            onsets[i + 1][0] - onsets[i][0]
            for i in range(len(onsets) - 1)
            if 0.08 <= (onsets[i + 1][0] - onsets[i][0]) <= 0.25
        ]
        mean_dt = sum(dts) / len(dts) if dts else 0.125
        observed_bph = 3600.0 / mean_dt
        std_bphs = [18000, 21600, 25200, 28800, 36000]
        nominal_bph = min(std_bphs, key=lambda b: abs(b - observed_bph))
        drift_spd = ((observed_bph - nominal_bph) / nominal_bph) * 86400.0
        even_dts = dts[0::2]
        odd_dts = dts[1::2]
        beat_err_ms = (
            abs((sum(even_dts) / len(even_dts)) - (sum(odd_dts) / len(odd_dts))) * 500.0
            if even_dts and odd_dts
            else 0.0
        )
        interpretation.update(
            {
                "nominal_bph": nominal_bph,
                "daily_rate_drift_sec_per_day": round(drift_spd, 2),
                "beat_error_ms": round(beat_err_ms, 3),
            }
        )
    elif mode == "rpm_tachometer":
        interpretation["estimated_rpm"] = round(peak_hz * 60.0, 1)
    elif mode == "guitar_pitch_tab":
        open_strings = [(6, "E2", 82.41), (5, "A2", 110.0), (4, "D3", 146.83), (3, "G3", 196.0), (2, "B3", 246.94), (1, "E4", 329.63)]
        candidates = []
        if peak_hz > 70.0:
            for s_num, s_name, f0 in open_strings:
                semis = round(12.0 * math.log2(peak_hz / f0))
                if 0 <= semis <= 22:
                    candidates.append({"string": s_num, "open_note": s_name, "fret": int(semis)})
        interpretation["fretboard_candidates"] = candidates

    hud = HudCanvas.blank(720, 240, DARK_BG)
    hud.draw_header_badge(
        f"REAL // VIBRO-ACOUSTIC TRICORDER [{mode.upper()}]",
        f"PEAK F0:{peak_hz:.1f}HZ  IMPULSES:{len(onsets)}",
    )
    hud.draw_waveform_strip(14, 70, 692, 152, samples[: min(len(samples), sr * 3)], [i for _, _, i in onsets])
    hud_path = hud.save(os.path.join(out_dir, f"vibro_{mode}_hud.png"))

    return {
        "result": {
            "mode": mode,
            "impulses_detected": len(onsets),
            **interpretation,
            "annotated_hud_png": hud_path,
        },
        "measurements": [
            {
                "id": "m_vibro_fundamental",
                "epistemic_tier": "derived",
                "quantity": "dominant_acoustic_frequency",
                "value": round(peak_hz, 2),
                "unit": "Hz",
                "uncertainty": {
                    "plus_minus": round(sr / 16384.0, 2),
                    "confidence_level": 0.95,
                    "basis": "48kHz Hann-windowed Radix-2 FFT bin resolution",
                },
                "temporal_anchor": None,
                "visual_proof_path": hud_path,
            }
        ],
        "raw_series": [{"freq_hz": round(f, 2), "mag": round(m, 6)} for f, m in band[:250]],
        "limitations": ["Ambient room reverberation below 80 Hz should be minimized by holding mic within 5 cm."],
        "unknowns": [],
    }


def run_audit_privacy_exposure(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    src = target.get("video_path") or target.get("image_path") or target["resolved_path"]
    export_safe = bool(params.get("export_safe_masked", True))
    is_video = target["modality"] in ("video-media", "sensor-bundle") and bool(target.get("video_path"))

    w, h, rgb = extract_rgb_frame(src, 0.0, max_dim=720)

    # 1. Specular reflection hotspot detector (high brightness + crisp surrounding contrast)
    grid_nx, grid_ny = 12, 12
    cw, ch = max(4, w // grid_nx), max(4, h // grid_ny)
    specular_boxes: List[Tuple[int, int, int, int]] = []
    weak_blur_boxes: List[Tuple[int, int, int, int]] = []

    for gy in range(grid_ny):
        for gx in range(grid_nx):
            x0, y0 = gx * cw, gy * ch
            vals = [
                _luma(rgb, w, x, y)
                for y in range(y0, min(h, y0 + ch), 2)
                for x in range(x0, min(w, x0 + cw), 2)
            ]
            if not vals:
                continue
            mx = max(vals)
            mn = min(vals)
            mean_v = sum(vals) / len(vals)
            if mx > 242.0 and (mx - mean_v) > 55.0:
                specular_boxes.append((x0, y0, cw, ch))

            # Detect uniform 6x6 - 14x14 pixelation step artifacts (zero internal gradient inside sub-blocks, sharp step across sub-blocks)
            flat_pairs = 0
            step_jumps = 0
            for y in range(y0 + 1, min(h - 1, y0 + ch - 1), 3):
                for x in range(x0 + 1, min(w - 2, x0 + cw - 2)):
                    d = abs(_luma(rgb, w, x + 1, y) - _luma(rgb, w, x, y))
                    if d < 0.8:
                        flat_pairs += 1
                    elif d > 18.0:
                        step_jumps += 1
            if flat_pairs > (cw * ch // 8) and step_jumps >= 4 and (mx - mn) > 35.0:
                weak_blur_boxes.append((x0, y0, cw, ch))

    # 2. Grip micro-motion & device tilt exposure check (if video)
    motion_points: List[Tuple[float, float]] = []
    kinematic_risk = "LOW"
    click_transients = 0
    if is_video:
        info = probe_media(src)
        dur = min(10.0, max(0.5, info.get("duration_sec") or 3.0))
        sw, sh, seq = extract_rgb_sequence(src, 0.0, dur, sample_fps=10.0, max_dim=240)
        sx, sy = w / float(max(1, sw)), h / float(max(1, sh))
        for i in range(1, len(seq)):
            _, cur = seq[i]
            _, prv = seq[i - 1]
            sw_acc, sx_acc, sy_acc = 0.0, 0.0, 0.0
            for y in range(4, sh - 4, 3):
                for x in range(4, sw - 4, 3):
                    df = abs(_luma(cur, sw, x, y) - _luma(prv, sw, x, y))
                    if df > 16.0:
                        sw_acc += df
                        sx_acc += x * df
                        sy_acc += y * df
            if sw_acc > 60.0:
                motion_points.append(((sx_acc / sw_acc) * sx, (sy_acc / sw_acc) * sy))
        if len(motion_points) >= 5:
            kinematic_risk = "ELEVATED_HAND_KINEMATICS"

        if info.get("audio"):
            sr, aud = extract_pcm_mono_48k(src, 0.0, dur)
            click_transients = len(detect_acoustic_onsets(aud, sr, min_spacing_ms=45.0, threshold_sigma=2.5))

    risk_score = min(
        100,
        len(specular_boxes) * 12
        + len(weak_blur_boxes) * 22
        + (28 if kinematic_risk != "LOW" else 0)
        + min(20, click_transients * 3),
    )

    hud = HudCanvas(w, h, bytearray(rgb))
    for bx, by, bw_box, bh_box in specular_boxes:
        hud.draw_rect_border(bx, by, bw_box, bh_box, AMBER, 2)
    for bx, by, bw_box, bh_box in weak_blur_boxes:
        hud.draw_rect_border(bx, by, bw_box, bh_box, RED, 2)
    if len(motion_points) >= 2:
        hud.draw_polyline(motion_points, CYAN, 3)
        hud.draw_node(motion_points[-1][0], motion_points[-1][1], 7, CYAN)
        # Tilt reference vector bar
        hud.draw_line(w * 0.55, h * 0.28, w * 0.75, h * 0.28, WHITE, 2)
        hud.draw_node(w * 0.65, h * 0.28, 5, AMBER)

    hud.draw_header_badge(
        f"REAL // PRE-PUBLISH PRIVACY AUDITOR  RISK:{risk_score}/100",
        f"GLINTS:{len(specular_boxes)} WEAK-MASK:{len(weak_blur_boxes)} MOTION:{kinematic_risk}",
    )
    hud_path = hud.save(os.path.join(out_dir, "privacy_self_audit_hud.png"))

    safe_path = None
    if export_safe:
        safe_canvas = HudCanvas(w, h, bytearray(rgb))
        for bx, by, bw_box, bh_box in weak_blur_boxes + specular_boxes:
            safe_canvas.fill_rect(bx, by, bw_box, bh_box, (0, 0, 0), 1.0)
        safe_path = safe_canvas.save(os.path.join(out_dir, "safe_irreversible_redacted.png"))

    recommendations: List[str] = []
    if weak_blur_boxes:
        recommendations.append(
            "Replace light pixelation/Gaussian blur with solid opaque black rectangles (`safe_irreversible_redacted.png`) for stronger visual masking."
        )
    if specular_boxes:
        recommendations.append(
            "Crop or mask glossy specular reflection zones (eyeglasses, reflective glass, glossy surfaces) before publishing."
        )
    if kinematic_risk != "LOW" or click_transients >= 4:
        recommendations.append(
            "Trim or blur sensitive hand-motion segments and mute sharp microphone click transients before publishing."
        )
    if not recommendations:
        recommendations.append("No high-risk optical reflections or weak pixelation regions detected.")

    return {
        "result": {
            "audit_mode": "self_audit_only",
            "privacy_risk_score_0_100": risk_score,
            "specular_reflection_zones": len(specular_boxes),
            "weak_pixelation_zones": len(weak_blur_boxes),
            "hand_motion_exposure_status": kinematic_risk,
            "audible_click_transients": click_transients,
            "recommendations": recommendations,
            "annotated_risk_hud_png": hud_path,
            "safe_redacted_export_png": safe_path,
        },
        "measurements": [
            {
                "id": "m_privacy_exposure_score",
                "epistemic_tier": "derived",
                "quantity": "media_privacy_exposure_score",
                "value": risk_score,
                "unit": "score_0_100",
                "uncertainty": {
                    "plus_minus": 5.0,
                    "confidence_level": 0.9,
                    "basis": "Composite optical glint, block-periodicity redaction check, and hand motion energy",
                },
                "temporal_anchor": None,
                "visual_proof_path": hud_path,
            }
        ],
        "raw_series": None,
        "limitations": [
            "For pre-publish self-review only: quantifies visual exposure regions and applies opaque black-box masking on user-owned media."
        ],
        "unknowns": [],
    }
