from __future__ import annotations

import json
import os
import struct
import subprocess
from typing import Any, Dict, List, Optional, Tuple

FFMPEG_BIN = os.environ.get("REAL_FFMPEG_COMMAND", "ffmpeg")
FFPROBE_BIN = os.environ.get("REAL_FFPROBE_COMMAND", "ffprobe")


def probe_media(path: str) -> Dict[str, Any]:
    cmd = [
        FFPROBE_BIN,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
    if proc.returncode != 0 or not proc.stdout.strip():
        raise RuntimeError(f"ffprobe failed on {path}: {proc.stderr.strip()[:300]}")
    data = json.loads(proc.stdout)
    streams = data.get("streams", [])
    fmt = data.get("format", {})

    video_info: Optional[Dict[str, Any]] = None
    audio_info: Optional[Dict[str, Any]] = None

    for st in streams:
        codec_type = st.get("codec_type")
        if codec_type == "video" and video_info is None:
            fps_raw = st.get("avg_frame_rate") or st.get("r_frame_rate") or "0/1"
            num, den = (fps_raw.split("/") + ["1"])[:2]
            fps = float(num) / float(den) if float(den) != 0 else 0.0
            video_info = {
                "codec": st.get("codec_name", "unknown"),
                "width": int(st.get("width", 0)),
                "height": int(st.get("height", 0)),
                "fps": round(fps, 3),
                "nb_frames": int(st["nb_frames"]) if str(st.get("nb_frames", "")).isdigit() else None,
                "pix_fmt": st.get("pix_fmt", "unknown"),
            }
        elif codec_type == "audio" and audio_info is None:
            audio_info = {
                "codec": st.get("codec_name", "unknown"),
                "sample_rate_hz": int(st.get("sample_rate", 0) or 0),
                "channels": int(st.get("channels", 0) or 0),
            }

    duration_sec = float(fmt.get("duration", 0.0) or 0.0)
    return {
        "duration_sec": round(duration_sec, 4),
        "size_bytes": int(fmt.get("size", 0) or 0),
        "format_name": fmt.get("format_name", "unknown"),
        "video": video_info,
        "audio": audio_info,
    }


def _resolve_frame_dims(path: str, max_dim: int, native_crop: bool = False) -> Tuple[int, int]:
    info = probe_media(path)
    v = info.get("video")
    if not v or v["width"] <= 0 or v["height"] <= 0:
        raise RuntimeError(f"No readable video/image stream in {path}")
    w, h = int(v["width"]), int(v["height"])
    if native_crop:
        return min(w, max_dim), min(h, max_dim)
    scale = min(1.0, float(max_dim) / float(max(w, h)))
    sw = max(16, int(round(w * scale)) // 2 * 2)
    sh = max(16, int(round(h * scale)) // 2 * 2)
    return sw, sh


def extract_rgb_frame(
    path: str, timestamp_sec: float = 0.0, max_dim: int = 720, *, native_crop: bool = False
) -> Tuple[int, int, bytearray]:
    sw, sh = _resolve_frame_dims(path, max_dim, native_crop)
    cmd = [
        FFMPEG_BIN,
        "-hide_banner",
        "-loglevel",
        "error",
    ]
    if native_crop:
        # Use the encoded pixel axes for sharpness and subpixel displacement.
        cmd += ["-noautorotate"]
    if timestamp_sec > 0.001:
        cmd += ["-ss", f"{timestamp_sec:.4f}"]
    cmd += [
        "-i",
        path,
        "-frames:v",
        "1",
        "-vf",
        f"crop={sw}:{sh}:exact=1" if native_crop else f"scale={sw}:{sh}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, timeout=20)
    expected = sw * sh * 3
    if len(proc.stdout) < expected and timestamp_sec > 0.001:
        return extract_rgb_frame(path, 0.0, max_dim)
    if len(proc.stdout) < expected:
        raise RuntimeError(
            f"Failed to decode RGB frame at {timestamp_sec}s from {path} (got {len(proc.stdout)}/{expected} bytes)"
        )
    return sw, sh, bytearray(proc.stdout[:expected])


def extract_rgb_sequence(
    path: str,
    start_sec: float = 0.0,
    duration_sec: float = 4.0,
    sample_fps: float = 12.0,
    max_dim: int = 320,
) -> Tuple[int, int, List[Tuple[float, bytearray]]]:
    sw, sh = _resolve_frame_dims(path, max_dim)
    cmd = [
        FFMPEG_BIN,
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{max(0.0, start_sec):.4f}",
        "-t",
        f"{max(0.2, duration_sec):.4f}",
        "-i",
        path,
        "-vf",
        f"fps={sample_fps:.3f},scale={sw}:{sh}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, timeout=30)
    frame_bytes = sw * sh * 3
    total_frames = len(proc.stdout) // frame_bytes
    frames: List[Tuple[float, bytearray]] = []
    for idx in range(total_frames):
        pts = start_sec + idx / sample_fps
        chunk = bytearray(proc.stdout[idx * frame_bytes : (idx + 1) * frame_bytes])
        frames.append((round(pts, 4), chunk))
    return sw, sh, frames


def extract_pcm_mono_48k(
    path: str,
    start_sec: float = 0.0,
    duration_sec: Optional[float] = None,
    sample_rate: int = 48000,
) -> Tuple[int, List[float]]:
    cmd = [
        FFMPEG_BIN,
        "-hide_banner",
        "-loglevel",
        "error",
        "-ss",
        f"{max(0.0, start_sec):.4f}",
    ]
    if duration_sec is not None:
        cmd += ["-t", f"{max(0.05, duration_sec):.4f}"]
    cmd += [
        "-i",
        path,
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "s16le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, timeout=25)
    raw = proc.stdout
    n_samples = len(raw) // 2
    if n_samples == 0:
        return sample_rate, []
    ints = struct.unpack(f"<{n_samples}h", raw[: n_samples * 2])
    inv = 1.0 / 32768.0
    return sample_rate, [s * inv for s in ints]
