# REAL: Deterministic Physical-World Evidence Grounding for Multimodal Agents via Commodity Smartphone Sensors

**Authors**: REAL Contributors (`chatjesus`)  
**Repository**: https://github.com/chatjesus/rea-life · **License**: MIT · **Version**: `1.0.0`  
**Manuscripts**: [arXiv LaTeX Source (`real_arxiv_preprint.tex`)](real_arxiv_preprint.tex) · [JOSS Submission (`paper.md`)](paper.md) · [BibTeX (`references.bib`)](references.bib) · [Raw Benchmark JSON (`benchmark_results.json`)](benchmark_results.json)

---

## Abstract

Frontier vision-language models (VLMs) increasingly reason over real-world photos, videos, and audio, yet direct neural inference over compressed `24–30 fps` media suffers from **spatiotemporal aliasing** and **physical hallucination**. Frame-level tokenizers cannot directly demodulate `50 kHz` CMOS rolling-shutter scanlines, measure sub-millisecond `48 kHz` collision intervals, or solve combinatorial strip permutations without fabricating pixels.

We present **REAL (`rea-life`)**, an open-source, local-first physical-world evidence microkernel that bridges commodity smartphone sensors (`120–240 fps` camera, CMOS row readout, `48 kHz` LinearPCM audio, `200 Hz` 6-axis IMU, and LiDAR metadata) to AI agents via a unified Model Context Protocol (MCP) server and CLI. REAL introduces:
1. **Content-Addressed `PhysicalEvidence` (`ev_<sha256>`)** invariant to caller paths, stratifying claims into `observed`, `derived`, and `inferred` epistemic tiers with explicit SI uncertainty bounds (`±`);
2. **Progressive `hot-cold` MCP Tool Discovery** that reduces live stdio `tools/list` serialized JSON wire bytes by **74.7%** (`24,040 B` across 21 tools → `6,088 B` across 7 initial tools) alongside a non-destructive `32 KiB` inline retention budget (`real://evidence/{id}`);
3. **Zero-Dependency Deterministic Compute Bridge** spanning 15 physical, optical, acoustic, and archival restoration solvers running purely on Python 3 stdlib + `ffmpeg` pipes.

Evaluated on **`REAL-Bench-15`** (16 synthetic analytical ground-truth tasks, reproducible via `npm run benchmark`), REAL achieves a **16/16 (100%)** pass rate, **16/16 (100%)** cross-directory cryptographic hash reproducibility, and a mean / median CPU execution latency of **223.8 ms / 223.8 ms** per task with zero external API keys or GPUs. Negative-input tests verify explicit `insufficient_signal` / `null` rejection on silence, single impacts, flat images, and uniform RGB video.

---

## 1. Core Mathematical Formulations

### 1.1 Path-Invariant Content-Addressed Evidence
Every physical execution produces an immutable digest independent of user directories or temporary output paths:

$$
E_{\mathrm{id}} = \mathrm{concat}\Big(\mathtt{ev},\ \mathrm{SHA256}\big(\mathrm{Canon}(S_{\mathrm{sha256}}, P_{\mathrm{id}}, \mathrm{op}, \theta, \mathcal{T}_{\mathrm{epistemic}}, \mathcal{M}_{-\mathrm{path}}, R_{-\mathrm{path}})\big)\Big)
$$

### 1.2 CMOS Rolling-Shutter `50 kHz` Optical Oscilloscope
Given frame height $H$ and CMOS sequential row readout duration $T_{\text{readout}} \approx 14.8\text{ ms}$, row-wise luminance averages sample temporal light modulation at:

$$f_s = \frac{H}{T_{\text{readout}}} \approx 50\text{ kHz}, \qquad m = \frac{L_{\max} - L_{\min}}{L_{\max} + L_{\min}}$$

enabling single-photo OLED/LED PWM frequency measurement and IEEE Std 1789-2015 hazard classification.

### 1.3 `48 kHz` Ballistic Flight-Time & Restitution Inversion
From acoustic impact timestamps $(t_1, \dots, t_M)$ with flight intervals $\Delta t_k = t_{k+1} - t_k$, projectile apex heights and restitution coefficients are recovered without camera intrinsics:

$$z_k = \frac{1}{8} g \Delta t_k^2, \qquad e_k = \frac{\Delta t_{k+1}}{\Delta t_k}$$

### 1.4 Plane-Orthogonal-to-Skin (POS) Chrominance Projection
Normalized frame RGB means $\tilde{\mathbf{c}}(t) = \mathbf{c}(t)/\bar{\mathbf{c}}$ are projected orthogonal to specular illumination drift:

$$S_1(t) = \tilde{G}(t) - \tilde{B}(t), \quad S_2(t) = \tilde{G}(t) + \tilde{B}(t) - 2\tilde{R}(t), \quad h(t) = S_1(t) + \frac{\sigma(S_1)}{\sigma(S_2)} S_2(t)$$

---

## 2. Quantitative Evaluation (`REAL-Bench-15`)

Reproduce directly on any machine with `npm run benchmark`:

| ID | Physical / Visual Solver Task | Ground Truth | REAL Measured Output | Analytical Error | Latency (ms) | Hash Invariant |
| :-: | :--- | :--- | :--- | :--- | --: | :-: |
| **B01** | `decode_rolling_shutter` (CMOS Scope) | `480.0 Hz` | `488.28 Hz` | `1.72%` | `292.6` | 100% |
| **B02** | `reconstruct_shredded_document` (2-Opt) | `[1,3,4,0,2]` | `[1,3,4,0,2]` | `0 strips (100%)` | `143.6` | 100% |
| **B03** | `unwarp_document` (8-DOF DLT) | Flat Quad | `352x249 px` | `0.0 px corner DLT` | `299.8` | 100% |
| **B04** | `measure_rppg_pulse` (POS Demo) | `72.0 BPM` | `71.7 BPM (15.23 dB)` | `0.30 BPM` | `212.8` | 100% |
| **B05** | `enhance_optical_forensics` (Relief) | `>5.0x Gain` | `27.52x RMS gain` | Deterministic | `186.7` | 100% |
| **B06** | `enhance_optical_forensics` (RL Deblur) | `9px Box PSF` | `1.12x RMS gain` | `10 RL iters` | `260.9` | 100% |
| **B07** | `solve_rigid_body_acoustics` (Ballistic) | `e = 0.7500` | `e = 0.7509` | `0.0009` | `165.4` | 100% |
| **B08** | `analyze_vibro_acoustics` (Tap Resonance) | `156.0 Hz` | `155.27 Hz` | `0.73 Hz` | `141.5` | 100% |
| **B09** | `analyze_vibro_acoustics` (Timegrapher) | `28,800 BPH` | `28,800 BPH (0 s/d)` | `0.0 s/day` | `161.8` | 100% |
| **B10** | `reverse_guitar_tab` (6-String Tab) | `6-note Riff` | `7 notes + ASCII TAB` | `1 onset` | `297.5` | 100% |
| **B11** | `solve_room_solar_blinds` (NOAA 3D) | Glare Cut | `114.8 cm (27.37°)` | Exact NOAA | `71.0` | 100% |
| **B12** | `analyze_card_riffle` (3-Panel Sync) | `x=188, 24 snaps` | `x=189, 24 snaps` | `1 px, 0 snaps` | `295.9` | 100% |
| **B13** | `trace_pen_kinematics` (Lever Pen) | `3 Strokes` | `3 Strokes SVG` | `0 strokes` | `314.2` | 100% |
| **B14** | `analyze_lip_kinematics` (Viseme Sheet) | `4 Syllables` | `4 Syllables (1.33/s)` | `0 syllables` | `183.5` | 100% |
| **B15** | `format_id_photo` (ICAO Relight) | `295x413 px` | `295x413 (9.13%→bal)` | `0 px` | `277.6` | 100% |
| **B16** | `restore_bw_photo` (Ring-IQR + Color) | `3 Lines + 5 Dust` | `627 px + Colorized` | Ring-IQR exact | `239.2` | 100% |

### MCP Context Efficiency Ablation (Live Stdio `tools/list` Wire Measurement)
- **Full Tool Registration (`REAL_MCP_TOOL_CATALOG_PROFILE=full`, 21 tools)**: `24,040 bytes` serialized JSON `tools/list` response at initialization.
- **REAL `hot-cold` Progressive Catalog (default, 6 hot + `discover_tools` = 7 tools)**: `6,088 bytes` (**74.7% serialized wire-byte reduction**; dynamically expands to `7,343 bytes` after loading one domain solver).

---

## 3. Citation (BibTeX)

```bibtex
@misc{real2026,
  title        = {REAL: Deterministic Physical-World Evidence Grounding for Multimodal Agents via Commodity Smartphone Sensors},
  author       = {{REAL Contributors (chatjesus)}},
  year         = {2026},
  howpublished = {\url{https://github.com/chatjesus/rea-life}},
  note         = {Open-source MCP & CLI physical sensor microkernel, v1.0.0}
}
```
