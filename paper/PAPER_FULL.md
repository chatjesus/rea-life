# REAL: Deterministic Physical-World Evidence Grounding for Multimodal Agents via Commodity Smartphone Sensors

**Authors**: REAL Contributors (`chatjesus`)  
**Repository**: https://github.com/chatjesus/rea-life · **Live Browser Lab**: https://chatjesus.github.io/rea-life/ · **License**: MIT · **Version**: `1.0.1`  
**Manuscripts**: [Compiled Preprint PDF (`real_arxiv_preprint.pdf`)](real_arxiv_preprint.pdf) · [arXiv LaTeX Source (`real_arxiv_preprint.tex`)](real_arxiv_preprint.tex) · [JOSS Submission (`paper.md`)](paper.md) · [BibTeX (`references.bib`)](references.bib) · [Raw Benchmark JSON (`benchmark_results.json`)](benchmark_results.json)

---

## Abstract

Frontier vision-language models (VLMs) increasingly reason over real-world photos, videos, and audio, yet direct neural inference over compressed `24–30 fps` media suffers from **spatiotemporal aliasing** and **physical hallucination**. Frame-level tokenizers cannot directly demodulate `30–50 kHz` CMOS rolling-shutter scanlines, measure sub-millisecond `48 kHz` collision intervals, or solve combinatorial strip permutations without fabricating pixels.

We present **REAL (`rea-life`)**, an open-source, local-first physical-world evidence microkernel that bridges commodity smartphone sensors (`120–240 fps` camera, CMOS row readout, `48 kHz` LinearPCM audio, `200 Hz` 6-axis IMU, and LiDAR metadata) to AI agents via a unified Model Context Protocol (MCP) server, 1:1 CLI, and zero-install browser lab. REAL introduces:
1. **Path-Invariant Content-Addressed `PhysicalEvidence` (`ev_<sha256>`)** stratifying claims into `observed`, `derived`, and `inferred` epistemic tiers with explicit SI uncertainty bounds (`±`) and explicit `insufficient_signal` / `null` failure states (zero silent fallbacks);
2. **Progressive `hot-cold` MCP Tool Discovery** that reduces live stdio `tools/list` serialized JSON wire bytes by **74.7%** (`24,040 B` across 21 tools → `6,088 B` across 7 initial tools, expanding to `7,343 B` after loading one solver) alongside a non-destructive `32 KiB` inline retention budget (`real://evidence/{id}`);
3. **Zero-Dependency Deterministic Compute Bridge** spanning 15 physical, optical, acoustic, and archival restoration solvers running purely on Python 3 stdlib + `ffmpeg` pipes.

Evaluated on **`REAL-Bench-15`** (16 synthetic analytical ground-truth tasks, reproducible via `npm run benchmark`), REAL achieves a **16/16 (100%)** pass rate, **16/16 (100%)** true cross-directory cryptographic hash reproducibility, a **1.5 ms** 4th-impact bounce prediction error from 3 audio peaks alone, **4/4 (100%)** negative-input honest rejection, and a mean / median CPU execution latency of **223.8 ms / 223.8 ms** per task with zero external API keys or GPUs.

---

## 1. Core Mathematical Formulations

### 1.1 Path-Invariant Content-Addressed Evidence
Every physical execution produces an immutable digest independent of user directories or temporary output paths (recursively stripping `_png`, `_svg`, `_path`, and `output_dir` fields before hashing):

$$
E_{\mathrm{id}} = \mathrm{concat}\Big(\mathtt{ev\_},\ \mathrm{SHA256}\big(\mathrm{Canon}(S_{\mathrm{sha256}}, P_{\mathrm{id}}, \mathrm{op}, \theta, \mathcal{T}_{\mathrm{epistemic}}, \mathcal{M}_{-\mathrm{path}}, R_{-\mathrm{path}})\big)\Big)
$$

### 1.2 CMOS Rolling-Shutter `30–50 kHz` Optical Oscilloscope
Given frame height $H$ and CMOS sequential row readout duration $T_{\text{readout}} \approx 14.8\text{ ms}$, row-wise luminance averages sample temporal light modulation at:

$$f_s = \frac{H}{T_{\text{readout}}}, \qquad m = \frac{L_{\max} - L_{\min}}{L_{\max} + L_{\min}}$$

enabling single-photo OLED/LED PWM frequency measurement and IEEE Std 1789-2015 hazard classification, gated by modulation depth ($m \ge 1.0\%$) and spectral peak prominence ($\ge 3.5\times$ median floor) to reject flat images.

### 1.3 `48 kHz` Ballistic Flight-Time & 4th-Impact Prediction
From the first three acoustic impact timestamps $(t_1, t_2, t_3)$ with flight intervals $\Delta t_1 = t_2 - t_1$ and $\Delta t_2 = t_3 - t_2$, apex height, restitution coefficient, and the 4th collision timestamp are predicted without camera calibration:

$$z_1 = \frac{1}{8} g \Delta t_1^2, \qquad e = \frac{\Delta t_2}{\Delta t_1}, \qquad \hat{t}_4 = t_3 + \frac{(t_3 - t_2)^2}{t_2 - t_1}$$

On the bundled 48 kHz bouncing-ball fixture (`e = 0.7500`), REAL predicts $\hat{t}_4 = 1.5375\text{ s}$ against measured $t_4 = 1.5360\text{ s}$ (**1.5 ms error**).

### 1.4 Plane-Orthogonal-to-Skin (POS) Chrominance Projection
Normalized frame RGB means $\tilde{\mathbf{c}}(t) = \mathbf{c}(t)/\bar{\mathbf{c}}$ are projected orthogonal to specular illumination drift, gated by chrominance energy and cardiac-band SNR ($\ge 3.0\text{ dB}$):

$$S_1(t) = \tilde{G}(t) - \tilde{B}(t), \quad S_2(t) = \tilde{G}(t) + \tilde{B}(t) - 2\tilde{R}(t), \quad h(t) = S_1(t) + \frac{\sigma(S_1)}{\sigma(S_2)} S_2(t)$$

---

## 2. Quantitative Evaluation (`REAL-Bench-15`, `v1.0.1`)

Reproduce directly on any machine with `npm run benchmark` (each task runs into two distinct directories `outDirA` and `outDirB` to verify true cross-directory SHA-256 invariance):

| ID | Physical / Visual Solver Task | Ground Truth | REAL Measured Output | Analytical Error | Latency (ms) | Cross-Dir Hash |
| :-: | :--- | :--- | :--- | :--- | --: | :-: |
| **B01** | `decode_rolling_shutter` (CMOS Scope) | `480.0 Hz` | `488.28 Hz` | `1.72%` | `234.7` | 100% |
| **B02** | `reconstruct_shredded_document` (2-Opt) | `[1,3,4,0,2]` | `[1,3,4,0,2]` | `0 strips (100%)` | `145.9` | 100% |
| **B03** | `unwarp_document` (8-DOF DLT) | Flat Quad | `352x249 px` | `0.0 px corner DLT` | `298.9` | 100% |
| **B04** | `measure_rppg_pulse` (POS Demo) | `72.0 BPM` | `71.7 BPM (15.23 dB)` | `0.30 BPM` | `212.8` | 100% |
| **B05** | `enhance_optical_forensics` (Relief) | `>5.0x Gain` | `27.52x RMS gain` | Deterministic | `189.1` | 100% |
| **B06** | `enhance_optical_forensics` (RL Deblur) | `9px Box PSF` | `1.12x RMS gain` | `10 RL iters` | `265.1` | 100% |
| **B07** | `solve_rigid_body_acoustics` (Ballistic) | `e = 0.7500` | `e = 0.7509` (`t4 err 1.5 ms`) | `0.0009` | `197.3` | 100% |
| **B08** | `analyze_vibro_acoustics` (Tap Resonance) | `156.0 Hz` | `155.27 Hz` | `0.73 Hz` | `142.4` | 100% |
| **B09** | `analyze_vibro_acoustics` (Timegrapher) | `28,800 BPH` | `28,800 BPH (0 s/d)` | `0.0 s/day` | `162.0` | 100% |
| **B10** | `reverse_guitar_tab` (6-String Tab) | `6-note Riff` | `7 notes + ASCII TAB` | `1 onset` | `295.4` | 100% |
| **B11** | `solve_room_solar_blinds` (NOAA 3D) | Glare Cut | `114.8 cm (27.37°)` | Exact NOAA | `63.5` | 100% |
| **B12** | `analyze_card_riffle` (3-Panel Sync) | `x=188, 24 snaps` | `x=189, 24 snaps` | `1 px, 0 snaps` | `299.9` | 100% |
| **B13** | `trace_pen_kinematics` (Lever Pen) | `3 Strokes` | `3 Strokes SVG` | `0 strokes` | `357.9` | 100% |
| **B14** | `analyze_lip_kinematics` (Viseme Sheet) | `4 Syllables` | `4 Syllables (1.33/s)` | `0 syllables` | `191.7` | 100% |
| **B15** | `format_id_photo` (ICAO Relight) | `295x413 px` | `295x413 (9.13%→bal)` | `0 px` | `270.7` | 100% |
| **B16** | `restore_bw_photo` (Ring-IQR + Color) | `3 Lines + 5 Dust` | `627 px + Colorized` | Ring-IQR exact | `254.3` | 100% |

### 2.1 Negative-Input Honesty & Failure-State Verification (`[P0-HONESTY]`)
Prior to `v1.0.1`, silent fallback defaults caused degenerate inputs (e.g., 2s of pure silence) to return plausible-looking numbers (`e = 0.76`). All silent fallbacks were removed and locked under automated regression tests (`npm test`, `42/42` passing):

| Negative Input Fixture | Solver Tested | Pre-Audit Failure Mode | `v1.0.1` Verified Behavior |
| :--- | :--- | :--- | :--- |
| 2.0 s pure silence WAV | `solve_rigid_body_acoustics` | Returned fallback `e = 0.76` | `signal_status = "insufficient_signal"`, `e = null`, `t4 = null` |
| Single impact WAV | `solve_rigid_body_acoustics` | Returned fallback `e = 0.76` | `signal_status = "insufficient_signal"`, `e = null` |
| Uniform flat gray PNG | `decode_rolling_shutter` | Returned spurious `95.02 Hz` | `signal_status = "insufficient_modulation"`, `pwm_hz = null` |
| Uniform constant RGB MP4 | `measure_rppg_pulse` | Returned spurious `45.7 BPM` | `signal_status = "insufficient_signal"`, `bpm = null` |

### 2.2 MCP Context Efficiency Ablation (Live Stdio `tools/list` Wire Measurement)
- **Full Tool Registration (`REAL_MCP_TOOL_CATALOG_PROFILE=full`, 21 tools)**: `24,040 bytes` serialized JSON `tools/list` response at initialization.
- **REAL `hot-cold` Progressive Catalog (default, 6 hot + `discover_tools` = 7 tools)**: `6,088 bytes` (**74.7% serialized wire-byte reduction**; dynamically expands to `7,343 bytes` after loading one domain solver via `notifications/tools/list_changed`).

---

## 3. Citation (BibTeX)

```bibtex
@misc{real2026,
  title        = {REAL: Deterministic Physical-World Evidence Grounding for Multimodal Agents via Commodity Smartphone Sensors},
  author       = {{REAL Contributors (chatjesus)}},
  year         = {2026},
  howpublished = {\url{https://github.com/chatjesus/rea-life}},
  note         = {Open-source MCP & CLI physical sensor microkernel, v1.0.1}
}
```
