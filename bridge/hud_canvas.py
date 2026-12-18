from __future__ import annotations

import math
import struct
import zlib
from typing import List, Sequence, Tuple

Color = Tuple[int, int, int]

CYAN: Color = (0, 240, 255)
AMBER: Color = (255, 176, 32)
GREEN: Color = (24, 242, 156)
RED: Color = (255, 68, 102)
WHITE: Color = (236, 246, 255)
DARK_BG: Color = (8, 14, 22)

FONT_5X7 = {
    " ": [0, 0, 0, 0, 0, 0, 0],
    "0": [14, 17, 19, 21, 25, 17, 14],
    "1": [4, 12, 4, 4, 4, 4, 14],
    "2": [14, 17, 1, 6, 8, 16, 31],
    "3": [31, 2, 4, 6, 1, 17, 14],
    "4": [2, 6, 10, 18, 31, 2, 2],
    "5": [31, 16, 30, 1, 1, 17, 14],
    "6": [6, 8, 16, 30, 17, 17, 14],
    "7": [31, 1, 2, 4, 8, 8, 8],
    "8": [14, 17, 17, 14, 17, 17, 14],
    "9": [14, 17, 17, 15, 1, 2, 12],
    "A": [14, 17, 17, 31, 17, 17, 17],
    "B": [30, 17, 17, 30, 17, 17, 30],
    "C": [14, 17, 16, 16, 16, 17, 14],
    "D": [28, 18, 17, 17, 17, 18, 28],
    "E": [31, 16, 16, 30, 16, 16, 31],
    "F": [31, 16, 16, 30, 16, 16, 16],
    "G": [14, 17, 16, 23, 17, 17, 15],
    "H": [17, 17, 17, 31, 17, 17, 17],
    "I": [14, 4, 4, 4, 4, 4, 14],
    "J": [7, 2, 2, 2, 2, 18, 12],
    "K": [17, 18, 20, 24, 20, 18, 17],
    "L": [16, 16, 16, 16, 16, 16, 31],
    "M": [17, 27, 21, 21, 17, 17, 17],
    "N": [17, 25, 21, 19, 17, 17, 17],
    "O": [14, 17, 17, 17, 17, 17, 14],
    "P": [30, 17, 17, 30, 16, 16, 16],
    "Q": [14, 17, 17, 17, 21, 18, 13],
    "R": [30, 17, 17, 30, 20, 18, 17],
    "S": [15, 16, 16, 14, 1, 1, 30],
    "T": [31, 4, 4, 4, 4, 4, 4],
    "U": [17, 17, 17, 17, 17, 17, 14],
    "V": [17, 17, 17, 17, 17, 10, 4],
    "W": [17, 17, 17, 21, 21, 27, 17],
    "X": [17, 17, 10, 4, 10, 17, 17],
    "Y": [17, 17, 10, 4, 4, 4, 4],
    "Z": [31, 1, 2, 4, 8, 16, 31],
    ".": [0, 0, 0, 0, 0, 12, 12],
    ":": [0, 12, 12, 0, 12, 12, 0],
    "-": [0, 0, 0, 31, 0, 0, 0],
    "+": [0, 4, 4, 31, 4, 4, 0],
    "/": [1, 2, 2, 4, 8, 8, 16],
    "%": [25, 25, 2, 4, 8, 19, 19],
    "#": [10, 31, 10, 10, 31, 10, 0],
    "=": [0, 0, 31, 0, 31, 0, 0],
    "(": [2, 4, 8, 8, 8, 4, 2],
    ")": [8, 4, 2, 2, 2, 4, 8],
    "[": [14, 8, 8, 8, 8, 8, 14],
    "]": [14, 2, 2, 2, 2, 2, 14],
    "_": [0, 0, 0, 0, 0, 0, 31],
}


def write_rgb_png(path: str, width: int, height: int, rgb: bytearray) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    stride = width * 3
    raw_rows = bytearray()
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgb[y * stride : (y + 1) * stride])
    compressed = zlib.compress(bytes(raw_rows), level=6)
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n")
        fh.write(chunk(b"IHDR", ihdr))
        fh.write(chunk(b"IDAT", compressed))
        fh.write(chunk(b"IEND", b""))


class HudCanvas:
    def __init__(self, width: int, height: int, buf: bytearray | None = None):
        self.width = width
        self.height = height
        self.buf = buf if buf is not None else bytearray(width * height * 3)

    @classmethod
    def blank(cls, width: int, height: int, bg: Color = DARK_BG) -> "HudCanvas":
        row = bytes(bg) * width
        buf = bytearray(row * height)
        return cls(width, height, buf)

    def set_px(self, x: int, y: int, color: Color, alpha: float = 1.0) -> None:
        if x < 0 or y < 0 or x >= self.width or y >= self.height:
            return
        idx = (y * self.width + x) * 3
        if alpha >= 0.999:
            self.buf[idx] = color[0]
            self.buf[idx + 1] = color[1]
            self.buf[idx + 2] = color[2]
        else:
            inv = 1.0 - alpha
            self.buf[idx] = int(self.buf[idx] * inv + color[0] * alpha)
            self.buf[idx + 1] = int(self.buf[idx + 1] * inv + color[1] * alpha)
            self.buf[idx + 2] = int(self.buf[idx + 2] * inv + color[2] * alpha)

    def fill_rect(
        self, x0: int, y0: int, w: int, h: int, color: Color, alpha: float = 0.78
    ) -> None:
        x1 = min(self.width, max(0, x0 + w))
        y1 = min(self.height, max(0, y0 + h))
        sx = max(0, x0)
        sy = max(0, y0)
        for y in range(sy, y1):
            for x in range(sx, x1):
                self.set_px(x, y, color, alpha)

    def draw_rect_border(
        self, x0: int, y0: int, w: int, h: int, color: Color, thickness: int = 2
    ) -> None:
        self.draw_line(x0, y0, x0 + w, y0, color, thickness)
        self.draw_line(x0 + w, y0, x0 + w, y0 + h, color, thickness)
        self.draw_line(x0 + w, y0 + h, x0, y0 + h, color, thickness)
        self.draw_line(x0, y0 + h, x0, y0, color, thickness)

    def draw_line(
        self,
        x0: float,
        y0: float,
        x1: float,
        y1: float,
        color: Color = CYAN,
        thickness: int = 2,
    ) -> None:
        dx = x1 - x0
        dy = y1 - y0
        steps = int(max(abs(dx), abs(dy), 1))
        r = max(0, thickness // 2)
        for i in range(steps + 1):
            t = i / steps
            cx = int(round(x0 + dx * t))
            cy = int(round(y0 + dy * t))
            for oy in range(-r, r + 1):
                for ox in range(-r, r + 1):
                    self.set_px(cx + ox, cy + oy, color)

    def draw_polyline(
        self, points: Sequence[Tuple[float, float]], color: Color = CYAN, thickness: int = 3
    ) -> None:
        for i in range(len(points) - 1):
            self.draw_line(
                points[i][0],
                points[i][1],
                points[i + 1][0],
                points[i + 1][1],
                color,
                thickness,
            )

    def draw_node(
        self, x: float, y: float, radius: int = 6, fill: Color = CYAN, ring: Color = DARK_BG
    ) -> None:
        cx, cy = int(round(x)), int(round(y))
        outer = radius + 2
        for oy in range(-outer, outer + 1):
            for ox in range(-outer, outer + 1):
                d2 = ox * ox + oy * oy
                if d2 <= radius * radius:
                    self.set_px(cx + ox, cy + oy, fill)
                elif d2 <= outer * outer:
                    self.set_px(cx + ox, cy + oy, ring)

    def draw_text(
        self, x: int, y: int, text: str, color: Color = WHITE, scale: int = 2
    ) -> None:
        cursor_x = x
        for ch in text.upper():
            glyph = FONT_5X7.get(ch, FONT_5X7[" "])
            for row_idx, row_bits in enumerate(glyph):
                for col_idx in range(5):
                    if (row_bits >> (4 - col_idx)) & 1:
                        for sy in range(scale):
                            for sx in range(scale):
                                self.set_px(
                                    cursor_x + col_idx * scale + sx,
                                    y + row_idx * scale + sy,
                                    color,
                                )
            cursor_x += 6 * scale

    def draw_header_badge(self, title: str, subtitle: str = "") -> None:
        box_h = 48 if subtitle else 30
        self.fill_rect(10, 10, min(self.width - 20, max(280, len(title) * 12 + 24)), box_h, DARK_BG, 0.84)
        self.draw_rect_border(10, 10, min(self.width - 20, max(280, len(title) * 12 + 24)), box_h, CYAN, 1)
        self.draw_text(18, 17, title, CYAN, scale=2)
        if subtitle:
            self.draw_text(18, 37, subtitle, WHITE, scale=1)

    def draw_waveform_strip(
        self,
        x0: int,
        y0: int,
        w: int,
        h: int,
        samples: Sequence[float],
        onset_indices: Sequence[int] = (),
        label: str = "48KHZ ACOUSTIC WAVEFORM",
    ) -> None:
        self.fill_rect(x0, y0, w, h, DARK_BG, 0.88)
        self.draw_rect_border(x0, y0, w, h, CYAN, 1)
        self.draw_text(x0 + 8, y0 + 6, label, CYAN, scale=1)
        if not samples or w <= 8:
            return
        mid_y = y0 + h // 2 + 4
        amp_h = max(8, (h - 24) // 2)
        n = len(samples)
        for px in range(4, w - 4):
            i0 = int((px - 4) / max(1, w - 8) * n)
            i1 = min(n, max(i0 + 1, int((px - 3) / max(1, w - 8) * n)))
            peak = max(abs(s) for s in samples[i0:i1])
            bar = int(min(1.0, peak * 1.4) * amp_h)
            self.draw_line(x0 + px, mid_y - bar, x0 + px, mid_y + bar, (40, 165, 245), 1)
        for idx in onset_indices:
            if 0 <= idx < n:
                px = 4 + int((idx / max(1, n)) * (w - 8))
                self.draw_line(x0 + px, y0 + 16, x0 + px, y0 + h - 4, AMBER, 2)

    def save(self, path: str) -> str:
        write_rgb_png(path, self.width, self.height, self.buf)
        return path
