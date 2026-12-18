from __future__ import annotations

import cmath
import math
from typing import List, Sequence, Tuple


def next_power_of_two(n: int) -> int:
    p = 1
    while p < n:
        p <<= 1
    return p


def fft_radix2(x: Sequence[complex]) -> List[complex]:
    n = len(x)
    if n <= 1:
        return list(x)
    if n & (n - 1) != 0:
        p = next_power_of_two(n)
        x = list(x) + [0j] * (p - n)
        n = p

    a = list(x)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            a[i], a[j] = a[j], a[i]

    length = 2
    while length <= n:
        half = length >> 1
        w_step = cmath.exp(-2j * math.pi / length)
        for start in range(0, n, length):
            w = 1 + 0j
            for k in range(half):
                u = a[start + k]
                v = a[start + k + half] * w
                a[start + k] = u + v
                a[start + k + half] = u - v
                w *= w_step
        length <<= 1
    return a


def rfft_spectrum(
    signal: Sequence[float], sample_rate_hz: float
) -> List[Tuple[float, float]]:
    if not signal:
        return []
    mean = sum(signal) / len(signal)
    n_orig = len(signal)
    n_fft = min(16384, next_power_of_two(n_orig))
    windowed: List[complex] = []
    use_len = min(n_orig, n_fft)
    for i in range(use_len):
        hann = 0.5 * (1.0 - math.cos(2.0 * math.pi * i / max(1, use_len - 1)))
        windowed.append(complex((signal[i] - mean) * hann, 0.0))
    if len(windowed) < n_fft:
        windowed.extend([0j] * (n_fft - len(windowed)))

    spec = fft_radix2(windowed)
    half = n_fft // 2
    scale = 2.0 / max(1, use_len)
    out: List[Tuple[float, float]] = []
    for k in range(1, half):
        freq = k * sample_rate_hz / n_fft
        mag = abs(spec[k]) * scale
        out.append((freq, mag))
    return out


def detect_acoustic_onsets(
    samples: Sequence[float],
    sample_rate_hz: int = 48000,
    min_spacing_ms: float = 16.0,
    threshold_sigma: float = 2.4,
) -> List[Tuple[float, float, int]]:
    """
    High-frequency first-difference transient envelope onset detector.
    Returns list of (time_offset_sec, normalized_strength, sample_index).
    """
    n = len(samples)
    if n < 256:
        return []

    hop = max(24, int(sample_rate_hz * 0.002))  # 2 ms hop
    env: List[float] = []
    for start in range(1, n - hop, hop):
        energy = 0.0
        for i in range(start, start + hop):
            diff = samples[i] - samples[i - 1]  # pre-emphasis high-pass
            energy += diff * diff
        env.append(math.sqrt(energy / hop))

    if len(env) < 5:
        return []

    flux: List[float] = [0.0]
    for i in range(1, len(env)):
        flux.append(max(0.0, env[i] - env[i - 1]))

    sorted_f = sorted(flux)
    median = sorted_f[len(sorted_f) // 2]
    mad = sorted(abs(v - median) for v in flux)[len(flux) // 2] + 1e-7
    thresh = max(median + threshold_sigma * 1.4826 * mad, max(flux) * 0.14)

    min_hops = max(1, int((min_spacing_ms / 1000.0) * sample_rate_hz / hop))
    peaks: List[Tuple[float, float, int]] = []
    max_flux = max(flux) or 1.0
    last_hop = -min_hops * 2

    for i in range(1, len(flux) - 1):
        if flux[i] >= thresh and flux[i] >= flux[i - 1] and flux[i] >= flux[i + 1]:
            if i - last_hop >= min_hops:
                sample_idx = i * hop
                t_sec = sample_idx / float(sample_rate_hz)
                peaks.append((round(t_sec, 5), round(flux[i] / max_flux, 4), sample_idx))
                last_hop = i
            elif peaks and flux[i] / max_flux > peaks[-1][1]:
                sample_idx = i * hop
                t_sec = sample_idx / float(sample_rate_hz)
                peaks[-1] = (round(t_sec, 5), round(flux[i] / max_flux, 4), sample_idx)
                last_hop = i

    return peaks
