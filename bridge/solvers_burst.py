"""Register a short burst on smoothed blocks. Drizzle only the original native samples."""

from __future__ import annotations

import hashlib
import math
import os
import statistics
import subprocess

from hud_canvas import AMBER, CYAN, GREEN, HudCanvas
from media_io import FFMPEG_BIN, probe_media


def _read_burst(path: str) -> tuple[int, int, float, list[bytes]]:
    video = probe_media(path)["video"]
    if not video or min(video["width"], video["height"]) < 64:
        raise ValueError("Use a video at least 64 x 64 pixels.")
    # Bound CPU and memory without resampling the sensor grid. Keep coded orientation.
    w, h = (min(256, video[key]) // 2 * 2 for key in ("width", "height"))
    data = subprocess.run(
        [
            FFMPEG_BIN,
            "-v",
            "error",
            "-nostdin",
            "-noautorotate",
            "-i",
            path,
            "-map",
            "0:v:0",
            "-vf",
            f"crop={w}:{h}",
            "-vsync",
            "0",
            "-frames:v",
            "12",
            "-pix_fmt",
            "gray",
            "-f",
            "rawvideo",
            "pipe:1",
        ],
        capture_output=True,
        check=True,
        timeout=20,
    ).stdout
    size = w * h
    if len(data) % size:
        raise ValueError("Incomplete frame in burst.")
    return w, h, video["fps"], [data[i : i + size] for i in range(0, len(data), size)]


def _smooth(frame, w: int) -> list[float]:
    # Separable 3-tap binomial low pass, used only for motion checks and registration.
    row = [0.0] * len(frame)
    for start in range(0, len(frame), w):
        for i in range(start + 1, start + w - 1):
            row[i] = frame[i - 1] + 2 * frame[i] + frame[i + 1]
    return (
        [0.0] * w
        + [(a + 2 * b + c) / 16 for a, b, c in zip(row, row[w:], row[2 * w :])]
        + [0.0] * w
    )


def _registration_plane(frame: bytes, w: int) -> list[float]:
    # A second pass suppresses high-frequency aliases that can bias subpixel fits.
    return _smooth(_smooth(frame, w), w)


def _match(ref, cur, w, block):
    # Integer SSD search with a distinct basin. Repeated patterns can tie far apart.
    scores = []
    for dy in range(-4, 5):
        for dx in range(-4, 5):
            offset = dy * w + dx
            ssd = sum((ref[i] - cur[i + offset]) ** 2 for i in block)
            scores.append((ssd, dx, dy))
    best, u, v = min(scores)
    if max(abs(u), abs(v)) == 4 or any(
        s <= 1.5 * best + len(block) and max(abs(x - u), abs(y - v)) > 1 for s, x, y in scores
    ):
        return None
    # Inverse compositional translation refinement. Reject flat or one-dimensional blocks.
    gx = [(ref[i + 1] - ref[i - 1]) / 2 for i in block]
    gy = [(ref[i + w] - ref[i - w]) / 2 for i in block]
    xx = sum(x * x for x in gx)
    yy = sum(y * y for y in gy)
    xy = sum(x * y for x, y in zip(gx, gy))
    det = xx * yy - xy * xy
    if det <= 4 * len(block) * (xx + yy):
        return None
    dx, dy = float(u), float(v)
    for _ in range(6):
        x, y = math.floor(dx), math.floor(dy)
        a, b = dx - x, dy - y
        ex = ey = error = 0.0
        for i, ix, iy in zip(block, gx, gy):
            j = i + y * w + x
            top = (1 - a) * cur[j] + a * cur[j + 1]
            bottom = (1 - a) * cur[j + w] + a * cur[j + w + 1]
            diff = ref[i] - ((1 - b) * top + b * bottom)
            ex += diff * ix
            ey += diff * iy
            error += diff * diff
        du, dv = (yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det
        dx += du
        dy += dv
        if max(abs(dx - u), abs(dy - v)) > 1:
            return None
        if max(abs(du), abs(dv)) < 0.001:
            break
    if error >= 64 * len(block):
        return None
    # Assess both patches at their midpoint. Symmetric interpolation avoids
    # mistaking the blur of a one-sided warp for a registration error.
    a, b = (dx - u) / 2, (dy - v) / 2
    sx, sy = (1 if a >= 0 else -1), (w if b >= 0 else -w)
    a, b = abs(a), abs(b)

    def sample(data, i, x, y):
        top = (1 - a) * data[i] + a * data[i + x]
        bottom = (1 - a) * data[i + y] + a * data[i + x + y]
        return (1 - b) * top + b * bottom

    mismatch = sum(
        (sample(ref, i, -sx, -sy) - sample(cur, i + u + v * w, sx, sy)) ** 2 for i in block
    )
    # RMS intensity discrepancy divided by RMS directional gradient, in pixels.
    return dx, dy, math.sqrt(2 * mismatch / (xx + yy))


def _register(ref, cur, w, h):
    shifts = []
    for y in (h // 4, h // 2, 3 * h // 4):
        for x in (w // 4, w // 2, 3 * w // 4):
            block = [(y + j) * w + x + i for j in range(-6, 6) for i in range(-6, 6)]
            shift = _match(ref, cur, w, block)
            if shift:
                shifts.append(shift)
    if len(shifts) < 5:
        return None
    dx, dy, mismatch = map(statistics.median, zip(*shifts))
    distances = [math.hypot(x - dx, y - dy) for x, y, _ in shifts]
    if sum(d <= 0.18 for d in distances) < 5:
        return None
    # Fit error can point in the same direction as between-block disagreement.
    spread = statistics.median(distances) + mismatch
    # Near a quarter pixel, a small error can manufacture an entire missing phase.
    # Withhold drops whose uncertainty reaches a 2x grid decision boundary.
    rounding = max(abs(d - round(2 * d) / 2) for d in (dx, dy))
    if rounding + max(0.02, spread) >= 0.25:
        return None
    return dx, dy, spread


def _repeats_samples(frame, shift, previous, w, h):
    # Inter-frame compression can copy whole blocks even when the container has
    # unique timestamps. Do not count an integer-translated copy as fresh support.
    for prev, old in previous:
        if old is None:
            continue
        dx, dy = old[0] - shift[0], old[1] - shift[1]
        if max(abs(dx - round(dx)), abs(dy - round(dy))) >= 0.25:
            continue
        offset = round(dy) * w + round(dx)
        matches = sum(
            frame[y * w + x] == prev[y * w + x + offset]
            for y in range(8, h - 8)
            for x in range(8, w - 8)
        )
        if 3 * matches >= 2 * (w - 16) * (h - 16):
            return True
    return False


def _drizzle(frames, shifts, w, h):
    """Point drops on the 2x lattice. A missing position receives no substitute."""
    size = 4 * w * h
    total = [0] * size
    counts = bytearray(size)
    low, high = bytearray([255]) * size, bytearray(size)
    conflict = bytearray(w * h)
    ref = _smooth(frames[0], w)
    for frame, shift in zip(frames, shifts):
        if shift is None:
            continue
        dx, dy, _ = shift
        # A feature at (x + dx, y + dy) belongs at (x, y) in reference coordinates.
        sx, sy = round(2 * dx), round(2 * dy)
        cur = _smooth(frame, w)
        for y in range(h):
            ty = 2 * y - sy
            if not 0 <= ty < 2 * h:
                continue
            for x in range(w):
                tx = 2 * x - sx
                if not 0 <= tx < 2 * w:
                    continue
                i, j = y * w + x, ty * (2 * w) + tx
                value = frame[i]
                counts[j] += 1
                total[j] += value
                low[j], high[j] = min(low[j], value), max(high[j], value)
                k = (ty // 2) * w + tx // 2
                if high[j] - low[j] > 24:
                    conflict[k] = 1
                # Within-phase agreement alone misses a moving object sampled just once.
                if (
                    1 <= x < w - 1
                    and 1 <= y < h - 1
                    and 2 <= tx < 2 * w - 4
                    and 2 <= ty < 2 * h - 4
                ):
                    a, b = tx % 2, (ty % 2) * w
                    expected = (ref[k] + ref[k + a] + ref[k + b] + ref[k + a + b]) / 4
                    if abs(cur[i] - expected) > 20:
                        conflict[k] = 1
    # Mask the entire 2 x 2 cell if any phase conflicts. Never silently erase a subject.
    pixels = bytearray(size)
    for j, count in enumerate(counts):
        if count and conflict[(j // (4 * w)) * w + (j % (2 * w)) // 2]:
            counts[j] = 255
        elif count:
            pixels[j] = round(total[j] / count)
    return pixels, counts


def _plot(out_dir, w, h, pixels, counts):
    canvas = HudCanvas.blank(2 * w + 12, h + 42)
    canvas.draw_text(2, 5, "2X SAMPLES", CYAN, scale=1)
    canvas.draw_text(w + 12, 5, "SUPPORT", CYAN, scale=1)
    missing, conflict = (39, 78, 191), (247, 58, 133)
    keys = [(missing, "GAP"), (conflict, "CONFLICT"), (AMBER, "1"), (CYAN, "2"), (GREEN, "3+")]
    x = 2
    for color, label in keys:
        canvas.fill_rect(x, h + 24, 8, 8, color)
        canvas.draw_text(x + 12, h + 24, label, scale=1)
        x += 24 + 6 * len(label)
    for i, count in enumerate(counts):
        if count == 255 or not count:
            left = right = conflict if count else missing
        else:
            left = (pixels[i],) * 3
            right = (AMBER, CYAN, GREEN)[min(3, count) - 1]
        x, y = i % w, i // w + 16
        canvas.set_px(x, y, left)
        canvas.set_px(x + w + 12, y, right)
    tag = hashlib.sha256(canvas.buf).hexdigest()[:16]
    return canvas.save(os.path.join(out_dir, f"burst_{tag}.png"))


def run_align_burst_superres(target: dict, params: dict, out_dir: str) -> dict:
    if params.get("intended_context") != "accessibility_or_own_media":
        raise ValueError("Use only owned or authorized accessibility material.")
    if not target.get("video_path"):
        raise ValueError("Burst alignment requires local video.")
    w, h, fps, frames = _read_burst(target["video_path"])
    result = {
        "signal_status": "insufficient_signal",
        "frames_decoded": len(frames),
        "fps": fps,
        "native_center_crop_px": [w, h],
    }
    evidence = {
        "result": result,
        "measurements": [],
        "raw_series": [],
        "unknowns": [],
        "limitations": [
            "Native center crop in coded orientation. Assumes a still scene and small translations.",
            "The 2x grid shows sampled luma, not guaranteed 2x optical resolution.",
            "Blue gaps and pink conflicts are unknown. Motion, blur, aliasing and compression may survive.",
            "Shifts describe decoded frames. Inter-frame prediction may obscure actual sensor motion.",
            "Frame rate comes from stream metadata. Frame timing assumes constant cadence.",
        ],
    }
    if len(frames) < 6 or min(abs(fps - 120), abs(fps - 240)) > 1:
        evidence["unknowns"].append("Supply 6-12 consecutive native frames at 120 or 240 fps.")
        return evidence
    ref = _registration_plane(frames[0], w)
    shifts = []
    phases = [0] * 4
    for i, frame in enumerate(frames):
        shift = _register(ref, _registration_plane(frame, w), w, h) if i else (0.0, 0.0, 0.0)
        repeated = shift is not None and _repeats_samples(frame, shift, zip(frames, shifts), w, h)
        if repeated:
            shift = None
        shifts.append(shift)
        row = {"frame": i, "accepted": shift is not None}
        if not shift:
            row["reason"] = "repeated_samples" if repeated else "ambiguous_registration"
        else:
            dx, dy, spread = shift
            phases[round(2 * dx) % 2 + 2 * (round(2 * dy) % 2)] += 1
            row.update(dx_px=round(dx, 5), dy_px=round(dy, 5), spread_px=round(spread, 5))
        evidence["raw_series"].append(row)
    result["phase_counts_00_10_01_11"] = phases
    result["frames_used"] = sum(phases)
    if sum(phases) < 6 or min(phases) == 0:
        evidence["unknowns"].append(
            "Need six consistent registrations and all four half-pixel phases."
        )
        return evidence
    pixels, counts = _drizzle(frames, shifts, w, h)
    conflicts, gaps = counts.count(255), counts.count(0)
    coverage = 1 - (conflicts + gaps) / len(counts)
    result.update(
        supported_fraction=round(coverage, 6),
        conflict_sites=conflicts,
        unsampled_sites=gaps,
        repeated_sites=sum(1 < n < 255 for n in counts),
    )
    if coverage < 0.8:
        evidence["unknowns"].append(
            "Too few consistent samples. Check for motion or exposure drift."
        )
        return evidence
    i = max((j for j, s in enumerate(shifts) if s), key=lambda j: math.hypot(*shifts[j][:2]))
    dx, dy, spread = shifts[i]
    result["signal_status"] = "ok"
    evidence["measurements"].append(
        {
            "id": "m_peak_shift",
            "epistemic_tier": "derived",
            "quantity": "peak_image_displacement",
            "value": round(math.hypot(dx, dy), 5),
            "unit": "px",
            "uncertainty": {
                "plus_minus": round(spread, 5),
                "confidence_level": None,
                "basis": (
                    "Median block deviation plus gradient-normalized fit residual. "
                    "Excludes systematic bias and grid rounding."
                ),
            },
            "temporal_anchor": {"start_pts_sec": 0, "end_pts_sec": i / fps, "frame_range": [0, i]},
            "visual_proof_path": _plot(out_dir, 2 * w, 2 * h, pixels, counts),
        }
    )
    return evidence
