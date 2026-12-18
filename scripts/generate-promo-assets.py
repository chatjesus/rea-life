#!/usr/bin/env python3
"""
Generate REAL (rea-life) open-source promotional visual assets:
1. docs/assets/social_preview_1280x640.png (GitHub Social Preview / OpenGraph card)
2. docs/assets/real_showcase_reel.gif (Top-of-README animated multi-solver HUD reel)
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from typing import List, Tuple

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "bridge"))

from hud_canvas import AMBER, CYAN, DARK_BG, GREEN, WHITE, HudCanvas  # noqa: E402
from media_io import extract_rgb_frame  # noqa: E402


def _blit_scaled(
    dst: HudCanvas,
    src_path: str,
    dx: int,
    dy: int,
    dw: int,
    dh: int,
    border_col: Tuple[int, int, int] = CYAN,
) -> None:
    sw, sh, rgb = extract_rgb_frame(src_path, 0.0, max_dim=960)
    # Fit aspect ratio inside (dw, dh)
    scale = min(dw / float(max(1, sw)), dh / float(max(1, sh)))
    rw = max(1, int(sw * scale))
    rh = max(1, int(sh * scale))
    ox = dx + (dw - rw) // 2
    oy = dy + (dh - rh) // 2
    dst.fill_rect(dx, dy, dw, dh, (5, 9, 15), 1.0)
    for y in range(rh):
        sy = min(sh - 1, int(y / scale))
        for x in range(rw):
            sx = min(sw - 1, int(x / scale))
            i = (sy * sw + sx) * 3
            dst.set_px(ox + x, oy + y, (rgb[i], rgb[i + 1], rgb[i + 2]))
    dst.draw_rect_border(dx, dy, dw - 1, dh - 1, border_col, 2)


def build_social_preview(assets_dir: str) -> str:
    w, h = 1280, 640
    c = HudCanvas.blank(w, h, (6, 10, 16))

    # Subtle engineering grid
    for gx in range(0, w, 40):
        c.draw_line(gx, 0, gx, h - 1, (12, 22, 34), 1)
    for gy in range(0, h, 40):
        c.draw_line(0, gy, w - 1, gy, (12, 22, 34), 1)

    c.draw_rect_border(12, 12, w - 25, h - 25, CYAN, 2)

    # Left hero column
    c.fill_rect(36, 40, 512, 32, (0, 240, 255), 0.14)
    c.draw_rect_border(36, 40, 512, 32, CYAN, 1)
    c.draw_text(48, 50, "OPEN-SOURCE PHYSICAL MCP + CLI ENGINE", CYAN, 2)

    c.draw_text(36, 104, "REAL", CYAN, 6)
    c.draw_text(218, 122, "(REA-LIFE) V1.0", WHITE, 3)

    c.draw_text(36, 182, "REVERSE ENGINEER REALITY", WHITE, 3)
    c.draw_text(36, 218, "WITH SMARTPHONE SENSORS", GREEN, 3)

    bullets = [
        ("22 MCP + CLI TOOLS", "78.3% PROGRESSIVE TOKEN SAVINGS", CYAN),
        ("15 PHYSICS SOLVERS", "ZERO EXTERNAL API KEYS / 100% LOCAL", GREEN),
        ("EV_SHA256 PROOFS", "OBSERVED / DERIVED / INFERRED TIERS", AMBER),
        ("5-SEC QR PAIRING", "CAMERA + 48KHZ PCM + 200HZ IMU", WHITE),
    ]
    by = 278
    for title, sub, col in bullets:
        c.fill_rect(36, by, 512, 58, (11, 19, 30), 0.94)
        c.draw_rect_border(36, by, 512, 58, col, 1)
        c.draw_text(50, by + 11, title, col, 2)
        c.draw_text(50, by + 35, sub, (175, 205, 230), 1)
        by += 70

    c.fill_rect(36, 568, 512, 38, (4, 16, 24), 1.0)
    c.draw_rect_border(36, 568, 512, 38, GREEN, 1)
    c.draw_text(50, 580, "NPX REA-LIFE STUDIO --TLS", GREEN, 2)

    # Right 2x2 Cyan HUD visual proof grid
    panels = [
        ("rigid_body_sports_ball_var_hud.png", 576, 40, 326, 272, CYAN, "48KHZ BALLISTIC VAR"),
        ("reconstructed_shred_document.png", 918, 40, 326, 272, GREEN, "2-OPT SHRED SOLVER"),
        ("lip_kinematics_viseme_hud.png", 576, 334, 326, 272, AMBER, "SILENT VISEME SHEET"),
        ("bw_restoration_hud.png", 918, 334, 326, 272, CYAN, "ARCHIVAL BW REPAIR"),
    ]
    for fname, px, py, pw, ph, col, badge in panels:
        _blit_scaled(c, os.path.join(assets_dir, fname), px, py, pw, ph, col)
        c.fill_rect(px + 6, py + 6, pw - 12, 22, (6, 10, 16), 0.88)
        c.draw_text(px + 12, py + 12, badge, col, 1)

    out_path = os.path.join(assets_dir, "social_preview_1280x640.png")
    return c.save(out_path)


def build_showcase_gif(assets_dir: str) -> str:
    slides: List[Tuple[str, str, str]] = [
        (
            "rigid_body_sports_ball_var_hud.png",
            "01 // 48KHZ BALLISTIC 3D SPORTS VAR",
            "Z = 1/8 G DT^2  |  RESTITUTION E = 0.7509  |  165 MS CPU",
        ),
        (
            "reconstructed_shred_document.png",
            "02 // ZERO-HALLUCINATION 2-OPT SHRED SOLVER",
            "EXACT STRIP ORDER [1,3,4,0,2]  |  ZERO FABRICATED PIXELS",
        ),
        (
            "rolling_shutter_oscilloscope_hud.png",
            "03 // 50KHZ CMOS ROLLING-SHUTTER OSCILLOSCOPE",
            "488.3 HZ DISPLAY PWM FLICKER  |  IEEE 1789 EYE-SAFETY",
        ),
        (
            "lip_kinematics_viseme_hud.png",
            "04 // SILENT VIDEO LIP + JAW VISEME KINEMATICS",
            "8-FRAME CONTACT SHEET + P/B/M CLOSURES + SYLLABLE PEAKS",
        ),
        (
            "id_photo_compliance_hud.png",
            "05 // LOCAL ICAO STUDIO ID PHOTO + RELIGHTING",
            "PORTRAIT MATTE + SIDE-LIGHT BALANCE + 1-INCH / VISA CROP",
        ),
        (
            "bw_restoration_hud.png",
            "06 // ARCHIVAL BW SCRATCH INPAINT + COLORIZE",
            "627 PX RING-IQR SCRATCHES ERASED + SILVER-HALIDE RECOVERY",
        ),
        (
            "guitar_tab_fretboard_hud.png",
            "07 // 48KHZ GUITAR PERFORMANCE TO 6-STRING TAB",
            "AUTOCORRELATION PITCH + ERGONOMIC FRETBOARD OPTIMIZATION",
        ),
    ]

    w, h = 840, 460
    tmp_dir = tempfile.mkdtemp(prefix="real-gif-")
    try:
        for idx, (fname, title, subtitle) in enumerate(slides):
            frame = HudCanvas.blank(w, h, DARK_BG)
            _blit_scaled(frame, os.path.join(assets_dir, fname), 16, 62, w - 32, h - 108, CYAN)
            frame.fill_rect(0, 0, w, 54, (8, 14, 22), 1.0)
            frame.draw_line(0, 54, w - 1, 54, CYAN, 2)
            frame.draw_text(18, 10, title, CYAN, 2)
            frame.draw_text(18, 34, subtitle, GREEN, 1)
            frame.draw_text(w - 235, 16, f"REAL-BENCH [{idx+1}/{len(slides)}]", AMBER, 2)

            frame.fill_rect(0, h - 36, w, 36, (8, 14, 22), 1.0)
            frame.draw_line(0, h - 36, w - 1, h - 36, (20, 55, 75), 1)
            frame.draw_text(18, h - 22, "GITHUB.COM/CHATJESUS/REA-LIFE  |  22 MCP + CLI TOOLS  |  100% LOCAL", WHITE, 1)
            frame.save(os.path.join(tmp_dir, f"slide_{idx:02d}.png"))

        out_gif = os.path.join(assets_dir, "real_showcase_reel.gif")
        palette = os.path.join(tmp_dir, "palette.png")
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-framerate",
                "0.75",
                "-i",
                os.path.join(tmp_dir, "slide_%02d.png"),
                "-vf",
                "palettegen=max_colors=128:stats_mode=full",
                palette,
            ],
            check=True,
        )
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-framerate",
                "0.75",
                "-i",
                os.path.join(tmp_dir, "slide_%02d.png"),
                "-i",
                palette,
                "-lavfi",
                "paletteuse=dither=bayer:bayer_scale=3",
                "-loop",
                "0",
                out_gif,
            ],
            check=True,
        )
        return out_gif
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> None:
    assets_dir = os.path.join(ROOT, "docs", "assets")
    social = build_social_preview(assets_dir)
    gif = build_showcase_gif(assets_dir)
    print("Generated:", social, os.path.getsize(social), "bytes")
    print("Generated:", gif, os.path.getsize(gif), "bytes")


if __name__ == "__main__":
    main()
