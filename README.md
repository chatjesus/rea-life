<div align="center">

# REAL (`rea-life`)

**Give your AI agent a physics lab.**

*I gave a computer three sounds. It predicted the fourth.*

Measure a bouncing ball's height from sound, predict the next impact before it lands, analyze display light flicker from a single photo, stitch torn strips with zero fabricated pixels, and turn guitar recordings into 6-string tabs — **100% locally, zero external API keys, ~224 ms on CPU.**

[![Try in Browser](https://img.shields.io/badge/%E2%96%B6%20Live%20Browser%20Lab-Try%20with%20Your%20Mic%20(Zero%20Install)-00f0ff?style=for-the-badge)](https://chatjesus.github.io/rea-life/)
[![CI](https://img.shields.io/github/actions/workflow/status/chatjesus/rea-life/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/chatjesus/rea-life/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-18f29c?style=for-the-badge)](LICENSE)

[![MCP Server](https://img.shields.io/badge/MCP-75.9%25%20smaller%20wire%20payload-18f29c?style=flat-square)](server.json)
[![Glama MCP Server](https://glama.ai/mcp/servers/chatjesus/rea-life/badges/score.svg)](https://glama.ai/mcp/servers/chatjesus/rea-life)
[![Hugging Face Space](https://img.shields.io/badge/Hugging%20Face-Mirror%20Space-ffb020?style=flat-square)](https://huggingface.co/spaces/chatjesus/rea-life)
[![Paper PDF](https://img.shields.io/badge/Paper%20PDF-REAL--Bench--15%20(16%2F16)-00f0ff?style=flat-square)](paper/real_arxiv_preprint.pdf)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-chatjesus-rea-life-84de24de/badge.svg)](https://www.tensorblock.co/mcp/servers/github-chatjesus-rea-life-84de24de)

<sub>**English** · [简体中文](docs/readme/README_zh.md) · [Live Browser Lab](https://chatjesus.github.io/rea-life/) · [Preprint PDF](paper/real_arxiv_preprint.pdf) · [Markdown Paper](paper/PAPER_FULL.md) · [15 Experiments](docs/viral-scenarios-atlas.md) · [Architecture](docs/development/architecture.md)</sub>

<br />

<img src="docs/assets/real_showcase_reel.gif" alt="REAL predicting the 4th bounce from 3 acoustic impacts with 1.5ms error" width="820" />

<sub>**3 sounds in → 4th bounce predicted before it hits.** From impacts #1–#3 (`0.150s`, `0.750s`, `1.200s`), REAL computes apex height $h = g\Delta t^2/8$ (`44.1 cm`), restitution $e = 0.7509$, and predicts impact #4 at `1.5375s` (measured `1.5360s`, **1.5 ms error**). [Download the 48kHz WAV](examples/bouncing_ball_e075.wav) · [Watch 15s MP4 with sound](docs/assets/real_bounce_prediction_demo.mp4) · [Try live with your own microphone →](https://chatjesus.github.io/rea-life/)</sub>

</div>

---

## Why REAL?

When you pass compressed 24–30 fps video or audio straight to a multimodal LLM and ask quantitative physical questions, frame tokenizers alias away sub-millisecond timing and models guess plausible-looking numbers.

**REAL** bridges commodity smartphone sensors (`50 kHz` CMOS row readout, `48 kHz` LinearPCM audio, `200 Hz` IMU) and **16 deterministic Python 3 stdlib + FFmpeg physics solvers** into one **CLI, Desktop/Mobile Studio, and progressive MCP server** for Claude Code, Codex, and Cursor:

- **Zero heavy ML dependencies**: Pure Python 3 stdlib + `ffmpeg` pipes (~224 ms mean CPU latency, 0 GB VRAM, zero cloud uploads).
- **Honest failure states**: Silence, single taps, flat photos, and uniform video return explicit `insufficient_signal` / `null` — never fabricated fallback numbers.
- **Content-addressed provenance (`ev_<sha256>`)**: Separates `observed`, `derived`, and `inferred` claims with SI units, `±` uncertainty bounds, and cross-directory hash invariance (`16/16`).
- **75.9% smaller MCP initial payload**: Live stdio `tools/list` starts with 7 hot tools (`6,088 bytes`) instead of 22 full tools (`25,224 bytes`), dynamically enabling domain solvers via `discover_tools`.

---

## Reproduce the Experiment Locally (30 Seconds)

**Prerequisites**: Node.js `>= 20.12`, Python `3.10+`, and `ffmpeg` (`ffprobe`). Local HTTPS QR phone pairing also uses `openssl`.

```bash
git clone https://github.com/chatjesus/rea-life.git
cd rea-life
npm install && npm run build

# 1. Reproduce the 3-sound -> 4th bounce prediction on the checked-in 48kHz WAV
node scripts/real.mjs solve-rigid-body-acoustics examples/bouncing_ball_e075.wav --json

# 2. Launch Bilingual Desktop + Smartphone QR Studio (Auto-HTTPS on your LAN)
npm run studio:tls

# 3. Verify production stdio MCP handshake & progressive discovery
npm run mcp:doctor
```

### Connect to Claude Code, Codex, or Cursor (One Command)

```bash
# Registers rea-life cleanly into Claude (~/.claude.json), Cursor (~/.cursor/mcp.json), and Codex (~/.codex/config.toml)
node scripts/real.mjs setup --yes
```

Then try asking your agent:
> *"Analyze `examples/bouncing_ball_e075.wav`. Show the impact timestamps, rebound heights, predicted 4th impact, and uncertainty."*
> *"Analyze `examples/guitar_riff_a_minor.wav` and return a playable 6-string ASCII guitar tab."*
> *"Inspect `examples/pwm_480hz_screen.png` for periodic rolling-shutter bands and explain how `sensor_readout_ms` calibration affects frequency."*

---

## 16 Local Solvers (3 Pillars)

### Pillar I — High-Frequency Sensor Physics VLMs Cannot See
| Solver | What It Computes Locally | CLI Example |
| :--- | :--- | :--- |
| **`solve_rigid_body_acoustics`** | 48kHz bounce apex heights ($h = g\Delta t^2/8$), restitution ($e$), and 4th-impact prediction | `node scripts/real.mjs solve-rigid-body-acoustics examples/bouncing_ball_e075.wav` |
| **`decode_rolling_shutter`** | Single-photo CMOS scanline band demodulation & IEEE 1789 flicker assessment | `node scripts/real.mjs decode-rolling-shutter examples/pwm_480hz_screen.png` |
| **`analyze_vibro_acoustics`** | Mechanical watch timegrapher (BPH & s/day drift), tap tomography resonance, RPM tachometer | `node scripts/real.mjs analyze-vibro-acoustics examples/watch_escapement_28800bph.wav --mode watch_timegrapher` |
| **`measure_rppg_pulse`** | Wang et al. POS chrominance projection optical pulse demo (rejects low-SNR frames) | `node scripts/real.mjs measure-rppg-pulse examples/rppg_72bpm_pulse.mp4` |
| **`analyze_card_riffle`** | Synchronized 3-panel frame + 48kHz audio burst tabletop kinematics | `node scripts/real.mjs analyze-card-riffle examples/card_riffle_demo.mp4` |

### Pillar II — Zero-Hallucination Document & Archival Optics
| Solver | What It Computes Locally | CLI Example |
| :--- | :--- | :--- |
| **`reconstruct_shredded_document`** | Multi-start 2-Opt boundary continuity puzzle reconstruction (0 fabricated pixels) | `node scripts/real.mjs reconstruct-shredded-document examples/shredded_receipt_5strips.png` |
| **`unwarp_document`** | 8-DOF DLT projective homography deskew + illumination shadow division | `node scripts/real.mjs unwarp-document examples/tilted_doc_quad.png` |
| **`enhance_optical_forensics`** | Raking-light surface relief enhancement & 1D Richardson-Lucy PSF deblurring | `node scripts/real.mjs enhance-optical-forensics examples/faded_receipt_relief.png` |
| **`restore_bw_photo`** | Ring-IQR scratch & dust pixel inpainting + archival sepia/color tonal recovery | `node scripts/real.mjs restore-bw-photo examples/vintage_bw_scratched.png` |
| **`align_burst_superres`** | Register a short handheld burst and show measured luma and support side by side | `node scripts/real.mjs align-burst-superres examples/shifted_burst_120fps.mp4 --intended-context accessibility_or_own_media` |

**Burst capture.** Center a still, textured target in your own or authorized accessibility footage. Use 6–12 consecutive frames at native 120 or 240 fps. The solver uses at most the first 12 frames and a central crop of up to 256 × 256 native pixels in coded orientation. Keep drift below about 3 pixels in each direction.

The left panel averages samples on a 2× grid. The right shows the count per site. Blue means no sample and pink marks inconsistent cells. Neither color represents scene detail. The solver withholds the proof if fewer than six frames agree, a half-pixel phase is missing, or support falls below 80%. A denser grid does not guarantee finer optical resolution. Use `--detail complete` to inspect each frame’s displacement relative to frame zero, in input pixels.

### Pillar III — Local-First Everyday Utilities (Zero Cloud Upload)
| Solver | What It Computes Locally | CLI Example |
| :--- | :--- | :--- |
| **`format_id_photo`** | 100% offline ICAO / 1-inch / 2-inch / US visa portrait crop, relighting & solid backdrop | `node scripts/real.mjs format-id-photo examples/casual_selfie_portrait.png --standard cn_1inch` |
| **`reverse_guitar_tab`** | 48kHz onset + pitch-to-6-string fretboard optimizer & ASCII tablature export | `node scripts/real.mjs reverse-guitar-tab examples/guitar_riff_a_minor.wav` |
| **`trace_pen_kinematics`** | Hardware-free smart pen: upper-barrel lever tracking + scratch audio stroke SVG | `node scripts/real.mjs trace-pen-kinematics examples/pen_barrel_writing.mp4` |
| **`solve_room_solar_blinds`** | NOAA 3D room solar azimuth/elevation raycaster for exact glare-cut blind drop | `node scripts/real.mjs solve-room-solar-blinds --latitude 37.77 --longitude -122.42` |
| **`analyze_lip_kinematics`** | Silent-clip viseme contact sheet & syllable rhythm for accessibility / dub-sync | `node scripts/real.mjs analyze-lip-kinematics examples/silent_lip_visemes.mp4` |
| **`audit_privacy_exposure`** | Pre-publish personal media self-audit exporting an irreversible solid black mask | `node scripts/real.mjs audit-privacy-exposure examples/low_blur_redaction_post.png --intended-action self_audit` |

---

## Benchmarks, Limitations & Honesty

Reproduce all 16 synthetic ground-truth evaluations + live stdio MCP wire-byte measurements in ~4 seconds:

```bash
npm run benchmark
```

- **Synthetic Regression Suite (`REAL-Bench-15`)**: `16/16` analytical checks pass; `16/16 (100%)` cross-directory `ev_<sha256>` hash invariance; `223.8 ms` mean / `223.8 ms` median CPU latency.
- **Measured Live MCP Wire Savings**: `25,224 bytes` (22 tools, `REAL_MCP_TOOL_CATALOG_PROFILE=full`) → `6,088 bytes` (7 initial tools, default `hot-cold`) = **75.9% serialized JSON byte reduction**.
- **Important Real-World Limitations**:
  - `REAL-Bench-15` uses synthetic fixtures generated by `scripts/generate-examples.py` to test mathematical correctness deterministically; real smartphone recordings introduce room reverb, soft surfaces, curved paper shreds, and uncalibrated CMOS readout times (`sensor_readout_ms`).
  - All 16 solvers intentionally use classical DSP and projective geometry rather than gigabyte neural weights. When a signal falls below physical detection thresholds (silence, flat image, low chrominance SNR), REAL reports `insufficient_signal` / `null` instead of guessing.

---

## Architecture, Attribution & Contributing

- Inspired by the clean-architecture MCP microkernel of [morluto/rea](https://github.com/morluto/rea), extended from software binaries to physical-world smartphone sensors.
- Full technical write-up, equations, and BibTeX citation: [paper/PAPER_FULL.md](paper/PAPER_FULL.md) · [CITATION.cff](CITATION.cff).
- Want to add a new zero-dependency physical solver (e.g., room RT60 clap acoustics, lens MTF50 sharpness, burst super-resolution)? Check open [Issues #1–#4](https://github.com/chatjesus/rea-life/issues) and [Discussions](https://github.com/chatjesus/rea-life/discussions).
- Security & authorized-use policy: [SECURITY.md](SECURITY.md) · [DISCLAIMER.md](DISCLAIMER.md). MIT License.
