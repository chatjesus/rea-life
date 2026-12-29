#!/usr/bin/env python3
"""Generate deterministic ground-truth physical benchmark fixtures in examples/."""

from __future__ import annotations

import json
import math
import os
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "bridge"))

from hud_canvas import DARK_BG, WHITE, HudCanvas, write_rgb_png  # noqa: E402


def gen_pwm_480hz_image(path: str) -> None:
    w, h = 640, 740
    fs = h / 0.0148
    freq = 480.0
    rgb = bytearray(w * h * 3)
    for y in range(h):
        t = y / fs
        pwm = 1.0 if math.sin(2.0 * math.pi * freq * t) >= -0.1 else 0.35
        base = 175.0 * pwm
        for x in range(w):
            vignette = 1.0 - 0.15 * abs((x - w * 0.5) / (w * 0.5))
            val = max(0, min(255, int(base * vignette)))
            idx = (y * w + x) * 3
            rgb[idx] = int(val * 0.92)
            rgb[idx + 1] = val
            rgb[idx + 2] = min(255, int(val * 1.05))
    write_rgb_png(path, w, h, rgb)


def gen_shredded_document(path: str) -> None:
    doc_w, doc_h = 300, 220
    doc = HudCanvas.blank(doc_w, doc_h, (238, 236, 228))
    doc.draw_text(16, 24, "REAL LAB RECEIPT #2026", (20, 25, 35), scale=2)
    doc.draw_line(14, 58, 286, 98, (30, 90, 200), thickness=4)
    doc.draw_text(16, 118, "TOTAL USD 1024.00", (25, 25, 30), scale=2)
    doc.draw_line(14, 156, 286, 195, (200, 50, 60), thickness=4)

    n_strips = 5
    sw = doc_w // n_strips
    perm = [3, 0, 4, 1, 2]
    gap = 18
    table_w = 24 + n_strips * sw + (n_strips - 1) * gap + 24
    table_h = doc_h + 48
    table = HudCanvas.blank(table_w, table_h, DARK_BG)

    for out_idx, src_idx in enumerate(perm):
        dst_x0 = 24 + out_idx * (sw + gap)
        src_x0 = src_idx * sw
        for y in range(doc_h):
            for dx in range(sw):
                si = (y * doc_w + (src_x0 + dx)) * 3
                table.set_px(
                    dst_x0 + dx,
                    24 + y,
                    (doc.buf[si], doc.buf[si + 1], doc.buf[si + 2]),
                )
    table.save(path)


def gen_bouncing_ball_wav(path: str, sr: int = 48000) -> None:
    dur = 2.0
    n = int(dur * sr)
    impacts = [0.15, 0.75, 1.20, 1.5375, 1.7906]
    samples = [0.0] * n
    for rank, t_imp in enumerate(impacts):
        amp = 0.85 * (0.75 ** rank)
        i0 = int(t_imp * sr)
        for k in range(int(0.018 * sr)):
            if i0 + k < n:
                tau = k / float(sr)
                samples[i0 + k] += (
                    amp
                    * math.exp(-tau * 260.0)
                    * math.sin(2.0 * math.pi * 1850.0 * tau)
                )
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        raw = struct.pack(
            f"<{n}h", *[max(-32767, min(32767, int(s * 32767))) for s in samples]
        )
        wf.writeframes(raw)


def gen_watermelon_tap_wav(path: str, sr: int = 48000) -> None:
    dur = 1.0
    n = int(dur * sr)
    samples = [0.0] * n
    i0 = int(0.12 * sr)
    for k in range(int(0.32 * sr)):
        tau = k / float(sr)
        samples[i0 + k] = (
            0.82 * math.exp(-tau * 18.0) * math.sin(2.0 * math.pi * 156.0 * tau)
        )
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        raw = struct.pack(
            f"<{n}h", *[max(-32767, min(32767, int(s * 32767))) for s in samples]
        )
        wf.writeframes(raw)


def gen_low_blur_redaction_screenshot(path: str) -> None:
    w, h = 480, 280
    canvas = HudCanvas.blank(w, h, (24, 30, 40))
    canvas.draw_text(24, 24, "PUBLIC POST PREVIEW", WHITE, scale=2)
    canvas.fill_rect(350, 30, 36, 36, (254, 254, 255), 1.0)
    for by in range(110, 190, 10):
        for bx in range(60, 300, 10):
            val = 60 + ((bx * 7 + by * 13) % 160)
            canvas.fill_rect(bx, by, 10, 10, (val, val, val), 1.0)
    canvas.save(path)


def gen_faded_receipt_relief(path: str) -> None:
    # Ultra-faint ±5 luma thermal receipt / notepad indentation nearly invisible to bare eyes
    w, h = 380, 220
    canvas = HudCanvas.blank(w, h, (236, 234, 228))
    canvas.draw_text(28, 46, "SECRET NOTEPAD #884", (228, 226, 220), scale=2)
    canvas.draw_text(28, 106, "FADED RECEIPT $42.50", (229, 227, 221), scale=2)
    canvas.draw_line(24, 154, 340, 154, (226, 224, 218), thickness=3)
    canvas.save(path)


def gen_tilted_doc_quad(path: str) -> None:
    # Perspective-skewed bright document quad on dark wood desk with uneven shadow gradient
    w, h = 460, 340
    canvas = HudCanvas.blank(w, h, (22, 26, 32))
    # Draw skewed bright paper quad TL(85,48), TR(365,68), BR(405,295), BL(52,272)
    for y in range(48, 296):
        t = (y - 48.0) / (295.0 - 48.0)
        xl = int(85 + (52 - 85) * t)
        xr = int(365 + (405 - 365) * t)
        shadow = 0.62 + 0.38 * (1.0 - t * 0.7)
        for x in range(xl, xr + 1):
            u = (x - xl) / max(1.0, float(xr - xl))
            base = 238.0 * (shadow * (0.85 + 0.15 * u))
            # Print crisp stripes/text bands inside paper
            ink = 0.25 if (0.20 < t < 0.28 and 0.12 < u < 0.85) or (0.48 < t < 0.56 and 0.12 < u < 0.72) else 1.0
            iv = max(0, min(255, int(base * ink)))
            canvas.set_px(x, y, (iv, iv, int(iv * 0.96)))
    canvas.save(path)


def gen_guitar_riff_wav(path: str, sr: int = 48000) -> None:
    # Plucked A-minor pentatonic riff: A2(110), C3(130.81), D3(146.83), E3(164.81), G3(196.0), A3(220.0)
    freqs = [110.0, 130.81, 146.83, 164.81, 196.0, 220.0]
    note_dur = 0.32
    total_n = int(len(freqs) * note_dur * sr)
    samples = [0.0] * total_n
    for idx, f0 in enumerate(freqs):
        i0 = int(idx * note_dur * sr)
        n_note = int(note_dur * sr)
        for k in range(n_note):
            tau = k / float(sr)
            env = math.exp(-tau * 5.2) * min(1.0, tau / 0.008)
            sig = (
                0.62 * math.sin(2.0 * math.pi * f0 * tau)
                + 0.24 * math.sin(4.0 * math.pi * f0 * tau)
                + 0.10 * math.sin(6.0 * math.pi * f0 * tau)
            )
            samples[i0 + k] = env * sig
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        raw = struct.pack(
            f"<{total_n}h", *[max(-32767, min(32767, int(s * 32767))) for s in samples]
        )
        wf.writeframes(raw)


def gen_shifted_burst(path: str) -> None:
    """Three passes over all four half-pixel phases of a continuous test chart."""
    width, height = 128, 96
    rng = random.Random(137)
    frames = bytearray()
    shifts = [(0, 0), (0.5, 0), (0.5, 0.5), (0, 0.5)]
    for ox, oy in [(0, 0), (-1, 1), (1, -1)]:
        for dx, dy in shifts:
            for y in range(height):
                for x in range(width):
                    u, v = x - ox - dx, y - oy - dy
                    # Coarse structure for registration + a fine grating above 0.5 cycles/px.
                    level = (
                        126
                        + 34 * math.sin(0.69 * u + 0.13 * v)
                        + 29 * math.cos(0.87 * v - 0.21 * u)
                        + 17 * math.sin(0.35 * u - 0.43 * v)
                        + 20 * math.cos(math.tau * 0.625 * u)
                    )
                    frames.append(round(level) + rng.randint(-4, 4))
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray",
            "-s", f"{width}x{height}", "-r", "120", "-i", "pipe:0", "-c:v", "libx264",
            "-crf", "5", "-pix_fmt", "yuv420p", "-threads", "1", path,
        ],
        input=frames, check=True, timeout=30,
    )


def gen_rppg_72bpm_mp4(path: str) -> None:
    # 6 seconds @ 24 fps, 160x120 skin patch with 1.20 Hz (72.0 BPM) green hemoglobin modulation
    w, h, fps, dur = 160, 120, 24, 6
    n_frames = fps * dur
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{w}x{h}",
        "-r",
        str(fps),
        "-i",
        "pipe:0",
        "-c:v",
        "libx264",
        "-crf",
        "12",
        "-pix_fmt",
        "yuv420p",
        path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    for f_idx in range(n_frames):
        t = f_idx / float(fps)
        cardiac = math.sin(2.0 * math.pi * 1.20 * t)  # exact 72.0 BPM
        drift = 2.0 * math.sin(2.0 * math.pi * 0.18 * t)  # common illumination drift (cancelled by POS!)
        r = max(0, min(255, int(196 + drift + 1.2 * cardiac)))
        g = max(0, min(255, int(146 + drift + 4.8 * cardiac)))
        b = max(0, min(255, int(124 + drift + 0.8 * cardiac)))
        proc.stdin.write(bytes([r, g, b]) * (w * h))
    proc.stdin.close()
    proc.wait(timeout=15)


def gen_silent_lip_visemes_mp4(path: str) -> None:
    # 3 seconds @ 20 fps: realistic lower-face skin patch with 4 distinct mouth aperture syllable cycles
    w, h, fps, dur = 200, 180, 20, 3
    n_frames = fps * dur
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{w}x{h}",
        "-r",
        str(fps),
        "-i",
        "pipe:0",
        "-c:v",
        "libx264",
        "-crf",
        "14",
        "-pix_fmt",
        "yuv420p",
        path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    for f_idx in range(n_frames):
        t = f_idx / float(fps)
        # 4 syllable openings across 3s
        open_amp = max(0.0, math.sin(2.0 * math.pi * (4.0 / 3.0) * t - 0.5)) ** 1.4
        rx = int(26 + 10 * (1.0 - open_amp))
        ry = max(2, int(2 + 22 * open_amp))
        jaw_y = int(146 + 12 * open_amp)
        cx, cy = w // 2, 112
        buf = bytearray(w * h * 3)
        for y in range(h):
            for x in range(w):
                idx = (y * w + x) * 3
                if y > jaw_y + ((x - cx) ** 2) // 260:
                    r, g, b = 34, 40, 48  # neck shadow below jaw
                else:
                    r, g, b = 216, 174, 148  # skin tone
                    dx = (x - cx) / float(max(1, rx))
                    dy = (y - cy) / float(max(1, ry))
                    d2 = dx * dx + dy * dy
                    if d2 <= 1.0:
                        r, g, b = 26, 14, 18  # dark oral cavity
                    elif d2 <= 1.55:
                        r, g, b = 178, 92, 96  # lip border
                buf[idx] = r
                buf[idx + 1] = g
                buf[idx + 2] = b
        proc.stdin.write(bytes(buf))
    proc.stdin.close()
    proc.wait(timeout=15)


def gen_casual_selfie_portrait(path: str) -> None:
    # Casual portrait against off-white/beige room wall with uneven left-window side lighting
    w, h = 360, 440
    canvas = HudCanvas.blank(w, h, (208, 198, 182))
    cx, head_cy = w // 2 + 12, 172
    for y in range(h):
        for x in range(w):
            # Subtle side-lighting ramp across portrait (bright left, dim right)
            side_lit = 1.14 - 0.30 * ((x - (cx - 90)) / 180.0)
            side_lit = max(0.76, min(1.16, side_lit))
            # Shoulders / navy shirt
            in_shirt = y > 282 and ((x - cx) / 138.0) ** 2 + ((y - 430) / 160.0) ** 2 <= 1.0
            # Neck
            in_neck = (238 <= y <= 298) and abs(x - cx) < 30
            # Head oval
            hx = (x - cx) / 72.0
            hy = (y - head_cy) / 92.0
            in_head = (hx * hx + hy * hy) <= 1.0
            in_hair = ((x - cx) / 78.0) ** 2 + ((y - (head_cy - 18)) / 88.0) ** 2 <= 1.0 and y < head_cy + 10
            if in_head:
                col = (
                    min(255, int(218 * side_lit)),
                    min(255, int(172 * side_lit)),
                    min(255, int(144 * side_lit)),
                )
                # Eyes & mouth details
                if (abs(x - (cx - 26)) < 8 or abs(x - (cx + 26)) < 8) and abs(y - (head_cy - 6)) < 4:
                    col = (34, 28, 26)
                elif abs(x - cx) < 18 and abs(y - (head_cy + 36)) < 3:
                    col = (162, 84, 82)
                canvas.set_px(x, y, col)
            elif in_hair:
                canvas.set_px(x, y, (32, 28, 26))
            elif in_neck:
                canvas.set_px(x, y, (int(196 * side_lit), int(152 * side_lit), int(124 * side_lit)))
            elif in_shirt:
                canvas.set_px(x, y, (34, 48, 72))
    canvas.save(path)


def gen_vintage_bw_scratched(path: str) -> None:
    # Low-contrast faded vintage monochrome scene (luma 72..182) with physical white/black emulsion scratches & dust
    w, h = 360, 260
    canvas = HudCanvas.blank(w, h, (148, 146, 138))
    for y in range(h):
        for x in range(w):
            if y < 95:
                lv = int(162 + (95 - y) * 0.22)  # faded bright sky
            elif y < 165:
                # Mountain / architectural silhouette
                ridge = 115 + int(22 * math.sin(x * 0.032))
                lv = 154 if y < ridge else int(96 + ((x * 7 + y * 5) % 14))
            else:
                # Textured foreground field
                lv = int(104 + 14 * math.sin(x * 0.14) * math.cos(y * 0.18))
            canvas.set_px(x, y, (lv, lv, max(0, lv - 4)))
    # Inject crisp 1px physical white & black film emulsion scratches and dust specks
    canvas.draw_line(64, 18, 84, 242, (252, 252, 250), thickness=1)
    canvas.draw_line(228, 22, 214, 236, (18, 18, 18), thickness=1)
    canvas.draw_line(110, 128, 290, 144, (248, 248, 246), thickness=1)
    for dx, dy in [(140, 62), (274, 86), (176, 198), (94, 178), (312, 162)]:
        canvas.set_px(dx, dy, (255, 255, 255))
        canvas.set_px(dx + 1, dy, (255, 255, 255))
    canvas.save(path)


def gen_motion_blurred_label(path: str) -> None:
    # Crisp label convolved with a 9px horizontal box PSF to test Richardson-Lucy IMU motion deblur
    w, h = 360, 140
    sharp = HudCanvas.blank(w, h, (24, 28, 36))
    sharp.draw_text(36, 48, "REAL DEBLUR 9PX", (240, 246, 255), scale=3)
    k = 9
    half = k // 2
    blurred = HudCanvas.blank(w, h, (24, 28, 36))
    for y in range(h):
        for x in range(w):
            sr = sg = sb = 0
            cnt = 0
            for dx in range(-half, half + 1):
                xx = min(w - 1, max(0, x + dx))
                i = (y * w + xx) * 3
                sr += sharp.buf[i]
                sg += sharp.buf[i + 1]
                sb += sharp.buf[i + 2]
                cnt += 1
            blurred.set_px(x, y, (sr // cnt, sg // cnt, sb // cnt))
    blurred.save(path)


def gen_watch_escapement_wav(path: str, sr: int = 48000) -> None:
    # 28,800 BPH = 8.000 beats/sec mechanical watch escapement (32 crisp tick/tock impulses over 4.0s)
    dur = 4.0
    n = int(dur * sr)
    samples = [0.0] * n
    beat_dt = 1.0 / 8.0  # 125.0 ms exact spacing -> 28,800 BPH
    t = 0.08
    while t < dur - 0.08:
        i0 = int(t * sr)
        for k in range(int(0.008 * sr)):
            if i0 + k < n:
                tau = k / float(sr)
                samples[i0 + k] += (
                    0.80
                    * math.exp(-tau * 750.0)
                    * math.sin(2.0 * math.pi * 4200.0 * tau)
                )
        t += beat_dt
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        raw = struct.pack(
            f"<{n}h", *[max(-32767, min(32767, int(s * 32767))) for s in samples]
        )
        wf.writeframes(raw)


def _mux_video_and_wav(
    raw_frames: list[bytes],
    w: int,
    h: int,
    fps: int,
    wav_samples: list[float],
    sr: int,
    out_mp4: str,
) -> None:
    tmp_dir = tempfile.mkdtemp(prefix="real-gen-")
    try:
        wav_path = os.path.join(tmp_dir, "audio.wav")
        with wave.open(wav_path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            raw = struct.pack(
                f"<{len(wav_samples)}h",
                *[max(-32767, min(32767, int(max(-1.0, min(1.0, s)) * 32767))) for s in wav_samples],
            )
            wf.writeframes(raw)

        cmd = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{w}x{h}",
            "-r",
            str(fps),
            "-i",
            "pipe:0",
            "-i",
            wav_path,
            "-c:v",
            "libx264",
            "-crf",
            "14",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-shortest",
            out_mp4,
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        assert proc.stdin is not None
        for fr in raw_frames:
            proc.stdin.write(fr)
        proc.stdin.close()
        proc.wait(timeout=20)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def gen_card_riffle_demo_mp4(path: str) -> None:
    # 3.0s @ 20 fps + 48kHz audio:
    # [0.0..1.2s] spread of 26 cards with protruding ornate card inserted at index 16
    # [1.2..2.0s] vertical cut packet edge stack (18 layers)
    # [2.0..3.0s] riffle shuffle with 24 crisp 48kHz snap impulses (22ms spacing)
    w, h, fps, dur, sr = 320, 200, 20, 3.0, 48000
    n_frames = int(fps * dur)

    spread = HudCanvas.blank(w, h, (26, 48, 38))
    # Draw 26 staggered white cards with dark inter-card shadows across center band
    for idx in range(26):
        cx = 28 + idx * 10
        spread.fill_rect(cx, 74, 8, 92, (232, 232, 226), 1.0)
        spread.draw_line(cx + 8, 74, cx + 8, 166, (30, 34, 42), 2)
    # Protruding inserted card above fan at x=188 with crisp high-frequency checkerboard card-back texture
    ix = 188
    for y in range(26, 76):
        for x in range(ix - 18, ix + 18):
            col = (210, 36, 52) if ((x // 3 + y // 3) % 2 == 0) else (240, 240, 240)
            spread.set_px(x, y, col)

    cut = HudCanvas.blank(w, h, (24, 34, 44))
    # Vertical stack of 18 card edges in center patch
    for layer in range(18):
        ly = 42 + layer * 6
        cut.fill_rect(100, ly, 120, 4, (232, 232, 228), 1.0)
        cut.draw_line(100, ly + 4, 220, ly + 4, (28, 32, 40), 2)

    frames: list[bytes] = []
    for f in range(n_frames):
        t = f / float(fps)
        frames.append(bytes(spread.buf if t < 1.25 else cut.buf))

    n_audio = int(dur * sr)
    audio = [0.0] * n_audio
    for snap in range(24):
        t_snap = 2.08 + snap * 0.024
        i0 = int(t_snap * sr)
        for k in range(int(0.006 * sr)):
            if i0 + k < n_audio:
                tau = k / float(sr)
                audio[i0 + k] += (
                    0.82 * math.exp(-tau * 700.0) * math.sin(2.0 * math.pi * 2400.0 * tau)
                )
    _mux_video_and_wav(frames, w, h, fps, audio, sr, path)


def gen_pen_barrel_writing_mp4(path: str) -> None:
    # 3.0s @ 20 fps + 48kHz audio: bright pen barrel moving through 3 strokes with paper-scratch bursts
    w, h, fps, dur, sr = 240, 180, 20, 3.0, 48000
    n_frames = int(fps * dur)
    frames: list[bytes] = []

    def barrel_xy(t: float) -> tuple[float, float, bool]:
        if 0.25 <= t <= 0.85:
            u = (t - 0.25) / 0.60
            return 90.0, 48.0 + 72.0 * u, True
        if 1.15 <= t <= 1.75:
            u = (t - 1.15) / 0.60
            return 90.0 + 64.0 * u, 84.0, True
        if 2.05 <= t <= 2.65:
            u = (t - 2.05) / 0.60
            return 154.0, 48.0 + 72.0 * u, True
        return 122.0, 62.0, False

    for f in range(n_frames):
        t = f / float(fps)
        bx, by, _ = barrel_xy(t)
        c = HudCanvas.blank(w, h, (26, 30, 38))
        # Draw tilted dark-cyan pen barrel whose upper tip sits at (bx, by)
        c.draw_line(int(bx), int(by), int(bx + 16), h - 10, (220, 238, 250), thickness=6)
        c.draw_node(bx, by, 5, (0, 240, 255))
        frames.append(bytes(c.buf))

    rng = random.Random(2026)
    n_audio = int(dur * sr)
    audio = [0.0] * n_audio
    for i in range(n_audio):
        t = i / float(sr)
        _, _, down = barrel_xy(t)
        if down:
            audio[i] = 0.08 * (rng.random() * 2.0 - 1.0)
    _mux_video_and_wav(frames, w, h, fps, audio, sr, path)


def gen_sample_real_bundle(bundle_dir: str, pwm_png: str, tap_wav: str) -> None:
    os.makedirs(bundle_dir, exist_ok=True)
    shutil.copyfile(pwm_png, os.path.join(bundle_dir, "frame.png"))
    shutil.copyfile(tap_wav, os.path.join(bundle_dir, "audio.wav"))
    imu_path = os.path.join(bundle_dir, "imu.ndjson")
    with open(imu_path, "w", encoding="utf-8") as fh:
        for i in range(40):
            fh.write(
                json.dumps(
                    {
                        "t_ms": i * 5.0,
                        "ax": round(0.02 * math.sin(i * 0.2), 4),
                        "ay": -9.806,
                        "az": 0.04,
                        "gx": 0.001,
                        "gy": -0.002,
                        "gz": 0.0,
                    }
                )
                + "\n"
            )
    manifest = {
        "format": "rea-life.bundle/v1",
        "bundle_id": "sample_phone_capture",
        "created_at": "2026-12-17T00:00:00.000Z",
        "device": {
            "model": "iPhone 17 Pro Reference Fixture",
            "platform": "ios",
        },
        "streams": {
            "video_file": None,
            "audio_file": "audio.wav",
            "image_file": "frame.png",
            "imu_ndjson_file": "imu.ndjson",
            "depth_dir": None,
        },
        "camera": {
            "fx": 1450.0,
            "fy": 1450.0,
            "cx": 320.0,
            "cy": 370.0,
            "rolling_shutter_readout_ms": 14.8,
            "shutter_exposure_ms": 0.5,
        },
        "notes": "Reference multi-sensor .real bundle (480Hz PWM frame + 156Hz tap audio + 200Hz IMU)",
    }
    with open(os.path.join(bundle_dir, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)


def main() -> None:
    ex_dir = os.path.join(ROOT, "examples")
    os.makedirs(ex_dir, exist_ok=True)
    pwm_png = os.path.join(ex_dir, "pwm_480hz_screen.png")
    tap_wav = os.path.join(ex_dir, "watermelon_tap_156hz.wav")
    gen_pwm_480hz_image(pwm_png)
    gen_shredded_document(os.path.join(ex_dir, "shredded_receipt_5strips.png"))
    gen_bouncing_ball_wav(os.path.join(ex_dir, "bouncing_ball_e075.wav"))
    gen_watermelon_tap_wav(tap_wav)
    gen_low_blur_redaction_screenshot(os.path.join(ex_dir, "low_blur_redaction_post.png"))
    gen_faded_receipt_relief(os.path.join(ex_dir, "faded_receipt_relief.png"))
    gen_motion_blurred_label(os.path.join(ex_dir, "motion_blurred_label.png"))
    gen_tilted_doc_quad(os.path.join(ex_dir, "tilted_doc_quad.png"))
    gen_guitar_riff_wav(os.path.join(ex_dir, "guitar_riff_a_minor.wav"))
    gen_watch_escapement_wav(os.path.join(ex_dir, "watch_escapement_28800bph.wav"))
    gen_shifted_burst(os.path.join(ex_dir, "shifted_burst_120fps.mp4"))
    gen_rppg_72bpm_mp4(os.path.join(ex_dir, "rppg_72bpm_pulse.mp4"))
    gen_silent_lip_visemes_mp4(os.path.join(ex_dir, "silent_lip_visemes.mp4"))
    gen_casual_selfie_portrait(os.path.join(ex_dir, "casual_selfie_portrait.png"))
    gen_vintage_bw_scratched(os.path.join(ex_dir, "vintage_bw_scratched.png"))
    gen_card_riffle_demo_mp4(os.path.join(ex_dir, "card_riffle_demo.mp4"))
    gen_pen_barrel_writing_mp4(os.path.join(ex_dir, "pen_barrel_writing.mp4"))
    gen_sample_real_bundle(os.path.join(ex_dir, "sample_phone_capture.real"), pwm_png, tap_wav)
    print("Generated 18 ground-truth physical benchmark fixtures (incl. .real bundle) in", ex_dir)


if __name__ == "__main__":
    main()
