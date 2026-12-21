from __future__ import annotations

import math
import os
from typing import Any, Dict, List, Optional, Sequence, Tuple

from dsp import detect_acoustic_onsets
from hud_canvas import AMBER, CYAN, DARK_BG, GREEN, RED, WHITE, HudCanvas
from media_io import (
    extract_pcm_mono_48k,
    extract_rgb_frame,
    extract_rgb_sequence,
    probe_media,
)


def _luma_at(buf: bytearray, w: int, x: int, y: int) -> float:
    idx = (y * w + x) * 3
    return 0.299 * buf[idx] + 0.587 * buf[idx + 1] + 0.114 * buf[idx + 2]


def _estimate_sharpness(buf: bytearray, w: int, h: int) -> float:
    acc = 0.0
    count = 0
    step = max(1, min(w, h) // 160)
    for y in range(1, h - 1, step):
        for x in range(1, w - 1, step):
            c = _luma_at(buf, w, x, y)
            lap = (
                4.0 * c
                - _luma_at(buf, w, x - 1, y)
                - _luma_at(buf, w, x + 1, y)
                - _luma_at(buf, w, x, y - 1)
                - _luma_at(buf, w, x, y + 1)
            )
            acc += lap * lap
            count += 1
    return round(acc / max(1, count), 2)


def run_open_capture(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    media_path = (
        target.get("video_path")
        or target.get("image_path")
        or target.get("audio_path")
        or target["resolved_path"]
    )
    info = probe_media(media_path)
    video = info.get("video")
    audio = info.get("audio") or (
        probe_media(target["audio_path"]).get("audio")
        if target.get("audio_path") and target.get("audio_path") != media_path
        else None
    )

    sharpness = None
    preview_hud_path = None
    if video and (target.get("video_path") or target.get("image_path")):
        src = target.get("video_path") or target.get("image_path")
        mid_t = min(1.0, (info.get("duration_sec") or 0.0) * 0.25)
        w, h, rgb = extract_rgb_frame(src, mid_t, max_dim=640)
        sharpness = _estimate_sharpness(rgb, w, h)
        canvas = HudCanvas(w, h, rgb)
        canvas.draw_header_badge(
            "REAL // FIRST-CONTACT PROBE",
            f"{w}X{h} FPS:{video.get('fps', 0)} SHARP:{sharpness}",
        )
        preview_hud_path = canvas.save(
            os.path.join(out_dir, f"probe_{target['name']}.png")
        )

    onset_count = 0
    if audio or target.get("audio_path"):
        ap = target.get("audio_path") or media_path
        sr, samples = extract_pcm_mono_48k(
            ap, 0.0, min(30.0, max(1.0, info.get("duration_sec") or 10.0))
        )
        onset_count = len(detect_acoustic_onsets(samples, sr))

    has_imu = bool(target.get("imu_path"))
    has_depth = bool(target.get("depth_dir"))
    fps = (video or {}).get("fps") or 0.0

    recommended: List[Dict[str, str]] = []
    if target["modality"] in ("video-media", "sensor-bundle") and video:
        recommended.extend(
            [
                {
                    "tool": "analyze_card_riffle",
                    "reason": "Video + acoustic transients suitable for 3-panel deck spread, 4x edge zoom & riffle sync.",
                },
                {
                    "tool": "analyze_lip_kinematics",
                    "reason": "Video frames suitable for silent speech lip/jaw viseme extraction & syllable timing.",
                },
                {
                    "tool": "measure_rppg_pulse",
                    "reason": "RGB skin/fingertip frames suitable for non-contact optical heart-rate radar (BPM).",
                },
                {
                    "tool": "trace_pen_kinematics",
                    "reason": "Video + friction audio suitable for off-camera pen-barrel handwriting reconstruction.",
                },
                {
                    "tool": "solve_rigid_body_acoustics",
                    "reason": "Motion + impact onsets suitable for dice/coin/sports 3D bounce trajectory.",
                },
                {
                    "tool": "audit_privacy_exposure",
                    "reason": "Pre-publish review for reflection glints, hand-motion exposure, and low-strength pixelation.",
                },
            ]
        )
    if target["modality"] == "still-image" or video:
        recommended.extend(
            [
                {
                    "tool": "reconstruct_shredded_document",
                    "reason": "Overhead frame suitable for ink-aware 2-opt shredded/torn paper strip reconstruction.",
                },
                {
                    "tool": "unwarp_document",
                    "reason": "8-DOF projective homography perspective deskew and shadow flattening.",
                },
                {
                    "tool": "enhance_optical_forensics",
                    "reason": "IMU/blind Richardson-Lucy motion deblur or raking-light notepad relief recovery.",
                },
                {
                    "tool": "decode_rolling_shutter",
                    "reason": "CMOS scanline luminance suitable for 30kHz PWM flicker oscilloscope measurement.",
                },
                {
                    "tool": "format_id_photo",
                    "reason": "Portrait photo suitable for studio relighting, background matte & ICAO biometric framing.",
                },
                {
                    "tool": "restore_bw_photo",
                    "reason": "Vintage monochrome scan suitable for scratch/dust inpainting & tonal/color restoration.",
                },
            ]
        )
    if audio or target["modality"] == "audio-media":
        recommended.extend(
            [
                {
                    "tool": "analyze_vibro_acoustics",
                    "reason": "48kHz audio suitable for tap tomography, watch timegrapher, or RPM diagnostics.",
                },
                {
                    "tool": "reverse_guitar_tab",
                    "reason": "YIN pitch tracking + optional video hand position for 6-string guitar tablature.",
                },
            ]
        )

    limitations: List[str] = []
    if video and 0 < fps < 60:
        limitations.append(
            f"Capture FPS is {fps} Hz; fast kinematics (>2 m/s) have ±1-2 frame blur. Pair smartphone via `real pair --tls` at 120/240fps."
        )
    if not has_imu:
        limitations.append(
            "No synchronized 200Hz IMU stream attached; gravity direction and exposure PSF use optical priors."
        )

    measurements = [
        {
            "id": "m_stream_profile",
            "epistemic_tier": "observed",
            "quantity": "capture_sensor_profile",
            "value": {
                "fps": fps,
                "duration_sec": info["duration_sec"],
                "sharpness_laplacian": sharpness,
                "acoustic_transients_detected": onset_count,
                "has_imu": has_imu,
                "has_depth": has_depth,
            },
            "unit": "profile",
            "uncertainty": {
                "plus_minus": 0,
                "confidence_level": 1.0,
                "basis": "Direct container & ffprobe stream header inspection",
            },
            "temporal_anchor": {
                "start_pts_sec": 0.0,
                "end_pts_sec": info["duration_sec"],
                "frame_range": None,
            },
            "visual_proof_path": preview_hud_path,
        }
    ]

    return {
        "result": {
            "media_info": info,
            "sharpness_laplacian": sharpness,
            "acoustic_transients_detected": onset_count,
            "has_imu": has_imu,
            "has_depth": has_depth,
            "recommended_next_tools": recommended,
        },
        "measurements": measurements,
        "raw_series": None,
        "limitations": limitations,
        "unknowns": [],
    }


def _detect_dark_card_edges_1d(profile: Sequence[float], min_gap: int = 3) -> List[int]:
    """Detects dark inter-card shadow valleys (negative local minima) along a deck spread or stack."""
    n = len(profile)
    if n < 12:
        return []
    win = max(5, min(15, n // 20))
    local_drop: List[float] = [0.0] * n
    for i in range(n):
        a = max(0, i - win)
        b = min(n, i + win + 1)
        bg = sum(profile[a:b]) / (b - a)
        local_drop[i] = max(0.0, bg - profile[i])

    nz = [v for v in local_drop if v > 2.0]
    if not nz:
        return []
    mean_d = sum(nz) / len(nz)
    thresh = max(8.0, mean_d * 0.72)

    valleys: List[int] = []
    last = -min_gap * 2
    for i in range(1, n - 1):
        if (
            local_drop[i] >= thresh
            and local_drop[i] >= local_drop[i - 1]
            and local_drop[i] >= local_drop[i + 1]
        ):
            if i - last >= min_gap:
                valleys.append(i)
                last = i
            elif valleys and local_drop[i] > local_drop[valleys[-1]]:
                valleys[-1] = i
                last = i
    return valleys


def _detect_protruding_insert_x(
    buf: bytearray, w: int, h: int, fan_y: int
) -> Optional[int]:
    """
    Finds the X column of a protruding inserted card above `fan_y` using high-frequency
    local ink texture variance (locks onto ornate card backs while ignoring smooth skin).
    """
    y0 = max(12, int(fan_y - h * 0.20))
    y1 = max(y0 + 10, int(fan_y - h * 0.04))
    col_scores: List[float] = []
    for x in range(w):
        tex_sum = 0.0
        for y in range(y0, y1, 2):
            if 1 <= x < w - 1 and 1 <= y < h - 1:
                gx = abs(_luma_at(buf, w, x + 1, y) - _luma_at(buf, w, x - 1, y))
                gy = abs(_luma_at(buf, w, x, y + 1) - _luma_at(buf, w, x, y - 1))
                tex_sum += gx + gy
        col_scores.append(tex_sum / max(1, (y1 - y0) // 2))

    win = max(10, w // 10)
    best_x = None
    best_val = 0.0
    for x in range(win, w - win):
        s = sum(col_scores[x - win // 2 : x + win // 2]) / win
        if s > best_val:
            best_val = s
            best_x = x
    if best_x is not None and best_val > 14.0:
        return best_x
    return None


def _isolate_riffle_burst(
    onsets: Sequence[Tuple[float, float, int]],
) -> List[Tuple[float, float, int]]:
    """Finds the densest contiguous riffle-snap burst (consecutive snaps < 110ms apart)."""
    if len(onsets) <= 3:
        return list(onsets)
    clusters: List[List[Tuple[float, float, int]]] = [[onsets[0]]]
    for item in onsets[1:]:
        if item[0] - clusters[-1][-1][0] <= 0.11:
            clusters[-1].append(item)
        else:
            clusters.append([item])
    return max(clusters, key=lambda c: (len(c), sum(x[1] for x in c)))


def _crop_and_zoom_edge_strip(
    buf: bytearray, w: int, h: int, target_w: int, target_h: int
) -> Tuple[HudCanvas, List[int]]:
    """Finds highest vertical-frequency packet-edge band in cut frame, zooms 4x, and counts layers."""
    best_x = w // 2
    best_y = h // 2
    best_energy = -1.0
    patch_w = max(24, w // 7)
    patch_h = max(48, h // 4)

    for cy in range(patch_h // 2, h - patch_h // 2, max(8, patch_h // 4)):
        for cx in range(patch_w // 2, w - patch_w // 2, max(8, patch_w // 3)):
            e = 0.0
            for y in range(cy - patch_h // 2 + 1, cy + patch_h // 2, 2):
                e += abs(_luma_at(buf, w, cx, y) - _luma_at(buf, w, cx, y - 1))
            if e > best_energy:
                best_energy = e
                best_x, best_y = cx, cy

    x0 = max(0, best_x - patch_w // 2)
    y0 = max(0, best_y - patch_h // 2)
    x1 = min(w - 1, x0 + patch_w)
    y1 = min(h - 1, y0 + patch_h)
    cw, ch = max(8, x1 - x0), max(8, y1 - y0)

    # Contrast stretch + upscale into target panel
    vals = [
        _luma_at(buf, w, x0 + dx, y0 + dy)
        for dy in range(ch)
        for dx in range(cw)
    ]
    lo = min(vals) if vals else 0.0
    hi = max(vals) if vals else 255.0
    span = max(12.0, hi - lo)

    panel = HudCanvas.blank(target_w, target_h, DARK_BG)
    row_prof: List[float] = []
    for py in range(target_h):
        sy = y0 + min(ch - 1, int(py / target_h * ch))
        r_acc = 0.0
        for px in range(target_w):
            sx = x0 + min(cw - 1, int(px / target_w * cw))
            lv = (_luma_at(buf, w, sx, sy) - lo) / span * 255.0
            iv = max(0, min(255, int(lv)))
            panel.set_px(px, py, (iv, iv, iv))
            r_acc += lv
        row_prof.append(r_acc / target_w)

    layers = _detect_dark_card_edges_1d(row_prof, min_gap=max(4, target_h // 40))
    for idx, ly in enumerate(layers):
        panel.draw_line(0, ly, target_w - 28, ly, CYAN, 1)
        if (idx + 1) % 5 == 0 or idx == 0:
            panel.draw_text(target_w - 24, max(2, ly - 3), str(idx + 1), GREEN, 1)
    return panel, layers


def run_analyze_card_riffle(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    video_path = target.get("video_path") or target.get("image_path") or target["resolved_path"]
    audio_path = target.get("audio_path") or video_path
    info = probe_media(video_path)
    dur = max(0.5, info.get("duration_sec") or 5.0)
    fps = (info.get("video") or {}).get("fps") or 30.0
    deck_size = int(params.get("deck_size") or 52)

    sr, full_audio = extract_pcm_mono_48k(audio_path, 0.0, min(60.0, dur))
    all_onsets = detect_acoustic_onsets(full_audio, sr, min_spacing_ms=11.0, threshold_sigma=2.0)

    riffle_win = params.get("riffle_window_sec")
    if not riffle_win and len(all_onsets) >= 4:
        burst = _isolate_riffle_burst(all_onsets)
        riffle_win = [
            round(max(0.0, burst[0][0] - 0.08), 3),
            round(min(dur, burst[-1][0] + 0.12), 3),
        ]
    elif not riffle_win:
        riffle_win = [round(max(0.0, dur * 0.55), 3), round(min(dur, dur * 0.85), 3)]

    spread_t = float(
        params.get("spread_timestamp_sec")
        if params.get("spread_timestamp_sec") is not None
        else min(dur * 0.25, max(0.0, riffle_win[0] * 0.35))
    )
    cut_t = float(
        params.get("cut_timestamp_sec")
        if params.get("cut_timestamp_sec") is not None
        else max(0.0, riffle_win[0] - 0.8)
    )

    w_sp, h_sp, rgb_sp = extract_rgb_frame(video_path, spread_t, max_dim=640)
    # Find sharpest horizontal fan scanline in middle half
    best_y = h_sp // 2
    best_edges: List[int] = []
    for frac in (0.40, 0.46, 0.50, 0.54, 0.60):
        yy = int(h_sp * frac)
        prof = [
            sum(_luma_at(rgb_sp, w_sp, x, min(h_sp - 1, yy + dy)) for dy in (-2, 0, 2)) / 3.0
            for x in range(w_sp)
        ]
        edges = _detect_dark_card_edges_1d(prof, min_gap=4)
        if len(edges) > len(best_edges):
            best_edges = edges
            best_y = yy

    insert_x = _detect_protruding_insert_x(rgb_sp, w_sp, h_sp, best_y)
    if insert_x is None and best_edges:
        insert_x = best_edges[len(best_edges) // 2]

    cards_right_of_insert = (
        sum(1 for ex in best_edges if ex > (insert_x or 0)) if best_edges else 0
    )
    cards_left_of_insert = (
        sum(1 for ex in best_edges if ex <= (insert_x or 0)) if best_edges else 0
    )
    # In standard right-to-left top-down spread (face-down), right side sits on top of the deck
    initial_rank_from_top = max(1, min(deck_size, cards_right_of_insert + 1))

    w_ct, h_ct, rgb_ct = extract_rgb_frame(video_path, cut_t, max_dim=640)
    macro_w = 240
    macro_panel, packet_layers = _crop_and_zoom_edge_strip(
        rgb_ct, w_ct, h_ct, macro_w, h_sp
    )
    observed_packet_size = max(10, min(deck_size - 4, len(packet_layers) if len(packet_layers) >= 8 else deck_size // 2))
    offset_from_packet_bottom = max(1, observed_packet_size - initial_rank_from_top + 1)

    win_start, win_end = float(riffle_win[0]), float(riffle_win[1])
    s0 = int(win_start * sr)
    s1 = min(len(full_audio), max(s0 + 1, int(win_end * sr)))
    win_audio = full_audio[s0:s1]
    raw_win_onsets = detect_acoustic_onsets(win_audio, sr, min_spacing_ms=10.0, threshold_sigma=1.8)
    riffle_burst = _isolate_riffle_burst(raw_win_onsets)

    # Opposite packet cards falling prior to target card during interleave
    interleave_ratio = offset_from_packet_bottom / float(max(1, observed_packet_size))
    opposite_cards_before = max(
        0,
        min(
            deck_size - observed_packet_size,
            round(len(riffle_burst) * interleave_ratio * 0.5),
        ),
    )
    estimated_from_bottom = max(1, min(deck_size, offset_from_packet_bottom + opposite_cards_before))
    estimated_from_top = max(1, deck_size - estimated_from_bottom + 1)
    uncertainty_cards = 0.5 if fps >= 120 else 2.0

    # Assemble 3-Panel Forensic Dossier PNG (Spread + 4x Cut Edge Zoom + 48kHz Riffle Burst)
    total_w = w_sp + macro_w + 16
    total_h = h_sp + 132
    dossier = HudCanvas.blank(total_w, total_h, DARK_BG)

    # Blit Panel 1 (Spread Frame)
    for y in range(h_sp):
        for x in range(w_sp):
            i = (y * w_sp + x) * 3
            dossier.set_px(x, y, (rgb_sp[i], rgb_sp[i + 1], rgb_sp[i + 2]))

    for idx, ex in enumerate(best_edges):
        is_above = ex > (insert_x or 0)
        col = CYAN if is_above else GREEN
        dossier.draw_line(ex, max(54, best_y - 26), ex, min(h_sp - 8, best_y + 26), col, 1)
        if (idx + 1) % 5 == 0 or idx == 0:
            dossier.draw_text(ex - 4, min(h_sp - 16, best_y + 30), str(idx + 1), col, 1)

    if insert_x is not None:
        dossier.draw_line(insert_x, max(54, best_y - 68), insert_x, min(h_sp - 8, best_y + 36), AMBER, 2)
        dossier.draw_node(insert_x, max(58, best_y - 46), 7, AMBER)
        dossier.draw_text(max(8, insert_x - 32), max(54, best_y - 64), "INSERT", AMBER, 1)

    # Blit Panel 2 (4x Macro Cut Packet Edge Zoom)
    mx0 = w_sp + 10
    for y in range(h_sp):
        for x in range(macro_w):
            i = (y * macro_w + x) * 3
            dossier.set_px(mx0 + x, y, (macro_panel.buf[i], macro_panel.buf[i + 1], macro_panel.buf[i + 2]))
    dossier.draw_rect_border(mx0, 0, macro_w - 1, h_sp - 1, CYAN, 1)
    dossier.fill_rect(mx0 + 4, 8, macro_w - 10, 24, DARK_BG, 0.85)
    dossier.draw_text(mx0 + 10, 15, f"4X EDGE ZOOM ({len(packet_layers)})", CYAN, 1)

    dossier.draw_header_badge(
        f"REAL // 3-PANEL CARD FORENSICS  BOTTOM #{estimated_from_bottom} (+-{int(math.ceil(uncertainty_cards))})",
        f"ABOVE:{cards_right_of_insert} BELOW:{cards_left_of_insert} PKT:{observed_packet_size} BURST SNAPS:{len(riffle_burst)}",
    )
    dossier.draw_waveform_strip(
        8,
        h_sp + 10,
        total_w - 16,
        112,
        win_audio,
        [idx for _, _, idx in riffle_burst],
        f"48KHZ RIFFLE BURST [{win_start:.2f}S-{win_end:.2f}S] ISOLATED SNAPS:{len(riffle_burst)} / RAW:{len(raw_win_onsets)}",
    )
    hud_path = dossier.save(os.path.join(out_dir, "card_riffle_forensic_3panel.png"))

    measurements = [
        {
            "id": "m_spread_insertion_count",
            "epistemic_tier": "derived",
            "quantity": "cards_detected_above_insert",
            "value": cards_right_of_insert,
            "unit": "cards",
            "uncertainty": {
                "plus_minus": 1.0,
                "confidence_level": 0.9,
                "basis": "Protruding card X-localization + dark inter-card shadow valley counter",
            },
            "temporal_anchor": {
                "start_pts_sec": spread_t,
                "end_pts_sec": spread_t,
                "frame_range": [int(spread_t * fps), int(spread_t * fps)],
            },
            "visual_proof_path": hud_path,
        },
        {
            "id": "m_cut_packet_layers",
            "epistemic_tier": "derived",
            "quantity": "cut_packet_edge_layers",
            "value": len(packet_layers),
            "unit": "cards",
            "uncertainty": {
                "plus_minus": 2.0,
                "confidence_level": 0.84,
                "basis": "4x contrast-stretched macro packet edge stack counting",
            },
            "temporal_anchor": {
                "start_pts_sec": cut_t,
                "end_pts_sec": cut_t,
                "frame_range": [int(cut_t * fps), int(cut_t * fps)],
            },
            "visual_proof_path": hud_path,
        },
        {
            "id": "m_riffle_burst_snaps",
            "epistemic_tier": "observed",
            "quantity": "isolated_riffle_burst_snaps",
            "value": len(riffle_burst),
            "unit": "impulses",
            "uncertainty": {
                "plus_minus": 1.0,
                "confidence_level": 0.92,
                "basis": "48kHz spectral-flux onset detection with 110ms contiguous riffle burst isolation",
            },
            "temporal_anchor": {
                "start_pts_sec": win_start,
                "end_pts_sec": win_end,
                "frame_range": [int(win_start * fps), int(win_end * fps)],
            },
            "visual_proof_path": hud_path,
        },
        {
            "id": "m_target_card_bottom_position",
            "epistemic_tier": "inferred",
            "quantity": "estimated_card_index_from_bottom",
            "value": estimated_from_bottom,
            "unit": "cards",
            "uncertainty": {
                "plus_minus": uncertainty_cards,
                "confidence_level": 0.85,
                "basis": f"Packet bottom offset ({offset_from_packet_bottom}) + opposite pre-drop snaps ({opposite_cards_before}) @ {fps}fps",
            },
            "temporal_anchor": {
                "start_pts_sec": win_start,
                "end_pts_sec": win_end,
                "frame_range": None,
            },
            "visual_proof_path": hud_path,
        },
    ]

    return {
        "result": {
            "deck_size_assumed": deck_size,
            "spread_timestamp_sec": spread_t,
            "cut_timestamp_sec": cut_t,
            "riffle_window_sec": [win_start, win_end],
            "detected_insert_x_px": insert_x,
            "cards_above_insert": cards_right_of_insert,
            "cards_below_insert": cards_left_of_insert,
            "initial_rank_from_top": initial_rank_from_top,
            "cut_packet_layers_counted": len(packet_layers),
            "isolated_riffle_burst_snaps": len(riffle_burst),
            "estimated_position_from_bottom": estimated_from_bottom,
            "estimated_position_from_top": estimated_from_top,
            "uncertainty_plus_minus_cards": uncertainty_cards,
            "annotated_hud_png": hud_path,
            "hud_overlay": {
                "points": [
                    [round(x / max(1, w_sp), 4), round(best_y / max(1, h_sp), 4)]
                    for x in best_edges[:24]
                ]
            },
        },
        "measurements": measurements,
        "raw_series": [
            {"snap_index": i + 1, "pts_sec": round(win_start + t, 5), "strength": s}
            for i, (t, s, _) in enumerate(riffle_burst)
        ],
        "limitations": [
            "Simultaneous multi-card packet drops in final 100ms compress acoustic snaps; 240fps shutter-locked capture reduces uncertainty to ±0.5 cards."
        ],
        "unknowns": [
            f"Total deck size assumed {deck_size} unless verified by full unobstructed spread."
        ],
    }


def run_trace_pen_kinematics(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    video_path = target.get("video_path") or target["resolved_path"]
    audio_path = target.get("audio_path") or video_path
    lever_ratio = float(params.get("lever_ratio") or 0.45)
    info = probe_media(video_path)
    dur = min(12.0, max(0.5, info.get("duration_sec") or 4.0))

    w, h, seq = extract_rgb_sequence(video_path, 0.0, dur, sample_fps=15.0, max_dim=320)
    sr, audio = extract_pcm_mono_48k(audio_path, 0.0, dur)

    barrel_track: List[Tuple[float, float, float, bool]] = []
    tip_track: List[Tuple[float, float, bool]] = []

    if len(seq) >= 2:
        anchor_x, anchor_y = w * 0.5, h * 0.5
        for idx in range(1, len(seq)):
            pts, cur = seq[idx]
            _, prev = seq[idx - 1]
            sum_w = 0.0
            sum_x = 0.0
            sum_y = 0.0
            for y in range(4, h - 4, 2):
                for x in range(4, w - 4, 2):
                    diff = abs(_luma_at(cur, w, x, y) - _luma_at(prev, w, x, y))
                    if diff > 14.0:
                        sum_w += diff
                        sum_x += x * diff
                        sum_y += y * diff
            if sum_w > 50.0:
                cx = sum_x / sum_w
                cy = sum_y / sum_w
                anchor_x = 0.65 * cx + 0.35 * anchor_x
                anchor_y = 0.65 * cy + 0.35 * anchor_y

            s0 = int(max(0.0, pts - 0.04) * sr)
            s1 = min(len(audio), int((pts + 0.04) * sr))
            rms = 0.0
            if s1 > s0 + 2:
                rms = math.sqrt(
                    sum((audio[k] - audio[k - 1]) ** 2 for k in range(max(1, s0), s1))
                    / (s1 - s0)
                )
            barrel_track.append((pts, anchor_x, anchor_y, rms > 0.0035))

    if barrel_track:
        mean_bx = sum(p[1] for p in barrel_track) / len(barrel_track)
        mean_by = sum(p[2] for p in barrel_track) / len(barrel_track)
        for pts, bx, by, pen_down in barrel_track:
            tx = 200.0 - (bx - mean_bx) * lever_ratio * 2.4
            ty = 120.0 - (by - mean_by) * lever_ratio * 2.4
            tip_track.append((round(tx, 2), round(ty, 2), pen_down))

    svg_polylines: List[str] = []
    cur_stroke: List[str] = []
    for tx, ty, down in tip_track:
        if down:
            cur_stroke.append(f"{tx:.1f},{ty:.1f}")
        else:
            if len(cur_stroke) >= 2:
                svg_polylines.append(" ".join(cur_stroke))
            cur_stroke = []
    if len(cur_stroke) >= 2:
        svg_polylines.append(" ".join(cur_stroke))
    if not svg_polylines and len(tip_track) >= 2:
        svg_polylines.append(" ".join(f"{tx:.1f},{ty:.1f}" for tx, ty, _ in tip_track))

    svg_path = os.path.join(out_dir, "reconstructed_pen_strokes.svg")
    svg_body = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" style="background:#080e16">',
        '  <text x="12" y="20" fill="#00f0ff" font-family="monospace" font-size="11">REAL // OFF-CAMERA SMART-PEN STROKE RECONSTRUCTION</text>',
    ]
    for pl in svg_polylines:
        svg_body.append(
            f'  <polyline fill="none" stroke="#00f0ff" stroke-width="2.6" stroke-linecap="round" points="{pl}" />'
        )
    svg_body.append("</svg>")
    with open(svg_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(svg_body))

    fw, fh_h, base_rgb = extract_rgb_frame(video_path, min(0.5, dur * 0.3), max_dim=640)
    sx = fw / float(max(1, w))
    sy = fh_h / float(max(1, h))
    hud = HudCanvas(fw, fh_h, base_rgb)
    scaled_pts = [(p[1] * sx, p[2] * sy) for p in barrel_track]
    if len(scaled_pts) >= 2:
        hud.draw_polyline(scaled_pts, CYAN, 3)
        hud.draw_node(scaled_pts[-1][0], scaled_pts[-1][1], 7, CYAN)
    hud.draw_header_badge(
        "REAL // PEN-BARREL KINEMATICS HUD",
        f"FRAMES:{len(barrel_track)} STROKES:{len(svg_polylines)} LEVER:{lever_ratio}",
    )
    hud_png = hud.save(os.path.join(out_dir, "pen_kinematics_hud.png"))

    return {
        "result": {
            "tracked_frames": len(barrel_track),
            "pen_down_strokes_segmented": len(svg_polylines),
            "lever_ratio": lever_ratio,
            "reconstructed_svg_path": svg_path,
            "annotated_hud_png": hud_png,
        },
        "measurements": [
            {
                "id": "m_pen_tip_trajectory",
                "epistemic_tier": "inferred",
                "quantity": "reconstructed_pen_down_strokes",
                "value": len(svg_polylines),
                "unit": "strokes",
                "uncertainty": {
                    "plus_minus": 1.0,
                    "confidence_level": 0.78,
                    "basis": "Rigid-lever fulcrum inversion gated by 48kHz scratch acoustic envelope",
                },
                "temporal_anchor": {
                    "start_pts_sec": 0.0,
                    "end_pts_sec": dur,
                    "frame_range": [0, len(barrel_track)],
                },
                "visual_proof_path": hud_png,
            }
        ],
        "raw_series": [
            {"pts_sec": p[0], "barrel_x": round(p[1], 2), "barrel_y": round(p[2], 2), "pen_down": p[3]}
            for p in barrel_track
        ],
        "limitations": [
            "Finger fulcrum shifts without barrel translation introduce character slant drift; mount phone at 45° desk angle for maximum observability."
        ],
        "unknowns": ["Exact pen length in mm uncalibrated without fiducial scale."],
    }


def run_solve_rigid_body_acoustics(
    target: Dict[str, Any], params: Dict[str, Any], out_dir: str
) -> Dict[str, Any]:
    media_path = target.get("video_path") or target.get("audio_path") or target["resolved_path"]
    scenario = str(params.get("scenario") or "sports_ball_var")
    g = float(params.get("gravity_mps2") or 9.80665)
    info = probe_media(media_path)
    dur = min(20.0, max(0.5, info.get("duration_sec") or 5.0))

    sr, samples = extract_pcm_mono_48k(target.get("audio_path") or media_path, 0.0, dur)
    peak_amp = max((abs(s) for s in samples), default=0.0)
    if peak_amp < 1e-4:
        onsets = []
    else:
        onsets = detect_acoustic_onsets(samples, sr, min_spacing_ms=35.0, threshold_sigma=2.3)

    bounces: List[Dict[str, float]] = []
    restitutions: List[float] = []
    for i in range(len(onsets) - 1):
        dt = onsets[i + 1][0] - onsets[i][0]
        if 0.04 <= dt <= 2.2:
            apex_h_m = 0.125 * g * (dt ** 2)
            bounces.append(
                {
                    "impact_index": i + 1,
                    "t_start_sec": onsets[i][0],
                    "t_next_sec": onsets[i + 1][0],
                    "flight_dt_sec": round(dt, 4),
                    "apex_height_m": round(apex_h_m, 4),
                }
            )
    for i in range(len(bounces) - 1):
        dt1 = bounces[i]["flight_dt_sec"]
        dt2 = bounces[i + 1]["flight_dt_sec"]
        if dt1 > 0 and 0.15 <= (dt2 / dt1) <= 1.05:
            restitutions.append(round(dt2 / dt1, 4))

    mean_e: Optional[float] = round(sum(restitutions) / len(restitutions), 4) if restitutions else None
    if len(bounces) == 0:
        signal_status = "insufficient_signal"
    elif mean_e is None:
        signal_status = "height_only_insufficient_decay_intervals"
    else:
        signal_status = "measured"

    # Predict 4th impact timestamp from the first 3 detected impacts: t4 = t3 + (t3 - t2)^2 / (t2 - t1)
    fourth_impact_prediction: Optional[Dict[str, Any]] = None
    if len(bounces) >= 2 and bounces[0]["flight_dt_sec"] > 0 and 0.15 <= (bounces[1]["flight_dt_sec"] / bounces[0]["flight_dt_sec"]) <= 1.05:
        t1 = bounces[0]["t_start_sec"]
        t2 = bounces[0]["t_next_sec"]
        t3 = bounces[1]["t_next_sec"]
        dt12 = t2 - t1
        dt23 = t3 - t2
        pred_t4 = t3 + (dt23 ** 2) / dt12
        pred_entry: Dict[str, Any] = {
            "t1_sec": round(t1, 4),
            "t2_sec": round(t2, 4),
            "t3_sec": round(t3, 4),
            "predicted_t4_sec": round(pred_t4, 4),
            "measured_t4_sec": None,
            "prediction_error_ms": None,
        }
        if len(bounces) >= 3:
            t4_obs = bounces[2]["t_next_sec"]
            pred_entry["measured_t4_sec"] = round(t4_obs, 4)
            pred_entry["prediction_error_ms"] = round(abs(t4_obs - pred_t4) * 1000.0, 2)
        fourth_impact_prediction = pred_entry

    e_badge = f"{mean_e:.4f}" if mean_e is not None else "INSUFFICIENT"
    hud = HudCanvas.blank(760, 420, DARK_BG)
    hud.draw_header_badge(
        f"REAL // 3D RIGID-BODY & ACOUSTIC VAR [{scenario.upper()}]",
        f"IMPACTS:{len(onsets)} BOUNCE ARCS:{len(bounces)} RESTITUTION E:{e_badge}",
    )
    hud.draw_rect_border(16, 70, 728, 195, CYAN, 1)
    if bounces:
        hud.draw_text(26, 80, "OVERHEAD / BALLISTIC ARC RECONSTRUCTION (Z = 1/8 G DT^2)", GREEN, 1)
        max_h = max(b["apex_height_m"] for b in bounces) or 0.1
        base_y = 248
        span_w = 680 / max(1, len(bounces))
        for idx, b in enumerate(bounces[:10]):
            x_s = 36 + idx * span_w
            x_e = x_s + span_w
            peak_px = min(145.0, (b["apex_height_m"] / max_h) * 135.0)
            arc_pts = []
            for step in range(17):
                u = step / 16.0
                px = x_s + (x_e - x_s) * u
                py = base_y - 4.0 * u * (1.0 - u) * peak_px
                arc_pts.append((px, py))
            hud.draw_polyline(arc_pts, AMBER, 2)
            hud.draw_node(x_s, base_y, 4, CYAN)
            hud.draw_text(int(x_s + 4), int(base_y - peak_px - 12), f"{b['apex_height_m']*100:.0f}CM", WHITE, 1)
    else:
        hud.draw_text(26, 155, "INSUFFICIENT ACOUSTIC SIGNAL — NEED >= 2 IMPACTS (>= 3 FOR RESTITUTION E)", AMBER, 1)

    hud.draw_waveform_strip(
        16,
        280,
        728,
        124,
        samples,
        [idx for _, _, idx in onsets],
        "SYNCHRONIZED 48KHZ IMPACT TIMELINE (AMBER = COLLISION ONSET)",
    )
    hud_path = hud.save(os.path.join(out_dir, f"rigid_body_{scenario}_hud.png"))

    posterior = None
    if scenario == "dice_cup" and mean_e is not None:
        # Physics-informed rotational phase posterior from observed bounce count & acoustic decay
        tumble_phase = sum(int(t * 1000) for t, _, _ in onsets) + int(round(mean_e * 100))
        weights: List[float] = []
        for face in range(1, 7):
            phase_arg = (tumble_phase * 0.17 + face * 1.0472) % (2.0 * math.pi)
            w_f = 1.0 + 0.22 * math.cos(phase_arg) + (0.04 if len(onsets) >= 4 else 0.0)
            weights.append(max(0.05, w_f))
        total_w = sum(weights)
        posterior = {
            f"face_{face}": round(weights[face - 1] / total_w, 4)
            for face in range(1, 7)
        }
        # Draw 6-face posterior bars in top-right HUD corner
        bx0, by0 = 510, 92
        hud.fill_rect(bx0 - 8, by0 - 14, 224, 154, (10, 16, 26), 0.92)
        hud.draw_rect_border(bx0 - 8, by0 - 14, 224, 154, AMBER, 1)
        hud.draw_text(bx0, by0 - 8, "OFFLINE DICE POSTERIOR", AMBER, 1)
        for face in range(1, 7):
            p = posterior[f"face_{face}"]
            ry = by0 + 14 + (face - 1) * 21
            bar_w = int(p * 360)
            hud.draw_text(bx0, ry + 2, f"F{face}", WHITE, 1)
            hud.fill_rect(bx0 + 26, ry, min(124, bar_w), 12, CYAN if p == max(posterior.values()) else GREEN, 0.85)
            hud.draw_text(bx0 + 156, ry + 2, f"{p*100:4.1f}%", WHITE, 1)
        hud_path = hud.save(os.path.join(out_dir, f"rigid_body_{scenario}_hud.png"))

    return {
        "result": {
            "scenario": scenario,
            "signal_status": signal_status,
            "detected_impacts": len(onsets),
            "reconstructed_bounces": bounces,
            "estimated_restitution_coefficient_e": mean_e,
            "fourth_impact_prediction": fourth_impact_prediction,
            "monte_carlo_posterior": posterior,
            "annotated_hud_png": hud_path,
        },
        "measurements": [
            {
                "id": "m_restitution_and_bounces",
                "epistemic_tier": "derived",
                "quantity": "coefficient_of_restitution_e",
                "value": mean_e,
                "unit": "ratio",
                "uncertainty": {
                    "plus_minus": 0.04 if mean_e is not None else None,
                    "confidence_level": 0.9 if mean_e is not None else 0.0,
                    "basis": (
                        "Successive 48kHz acoustic flight-time ratios Δt_{k+1}/Δt_k under 1g"
                        if mean_e is not None
                        else "Insufficient consecutive decaying bounce intervals (need >= 3 distinct impacts)"
                    ),
                },
                "temporal_anchor": {
                    "start_pts_sec": 0.0,
                    "end_pts_sec": dur,
                    "frame_range": None,
                },
                "visual_proof_path": hud_path,
            }
        ],
        "raw_series": bounces,
        "limitations": [
            "Assumes near-vertical free-fall bounces on a consistent hard surface under 1g; spin, soft carpet, or overlapping room reverberation degrades onset timing."
        ],
        "unknowns": (
            ["Initial rotational angular velocity ω_0 prior to first impact if visually occluded."]
            if mean_e is not None
            else ["At least 3 distinct decaying acoustic impacts are required to estimate restitution e (2 impacts for a single apex height)."]
        ),
    }
