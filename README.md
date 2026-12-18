<div align="center">

# REAL (`rea-life`): Reverse Engineer Anything in Life

**Local-First Physical-World Forensics & Smartphone Sensor HUD — Point your smartphone camera at reality and extract deterministic physical evidence (`ev_<sha256>`), down to the millisecond and millimeter.**

Inspired by the clean-architecture MCP microkernel of [morluto/rea](https://github.com/morluto/rea), **REAL** pairs a **Desktop + Smartphone PWA Studio (`real studio --tls`)**, **5-Second QR Camera/Sensor Pairing (`real pair --tls`)**, and **15 Deterministic Physical/Optical/Acoustic/Vision Solvers** with **MCP (`stdio` + Streamable HTTP) + CLI + Agent Skills**.

[![CI](https://github.com/chatjesus/rea-life/actions/workflows/ci.yml/badge.svg)](https://github.com/chatjesus/rea-life/actions/workflows/ci.yml)
[![Paper & REAL-Bench-15](https://img.shields.io/badge/Paper-REAL--Bench--15%20(16%2F16)-00f0ff?style=flat-square)](paper/PAPER_FULL.md)
[![MIT license](https://img.shields.io/badge/license-MIT-00f0ff?style=flat-square)](LICENSE)
[![MCP Server](https://img.shields.io/badge/MCP-22%20tools%20hot--cold-18f29c?style=flat-square)](server.json)
[![Glama MCP Server](https://glama.ai/mcp/servers/chatjesus/rea-life/badges/score.svg)](https://glama.ai/mcp/servers/chatjesus/rea-life)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.12-ffb020?style=flat-square)](package.json)

<sub>**English** · [简体中文](docs/readme/README_zh.md) · [Technical Paper & `REAL-Bench-15`](paper/PAPER_FULL.md) · [15 Physical Scenarios](docs/viral-scenarios-atlas.md) · [Architecture](docs/development/architecture.md) · [Security](SECURITY.md)</sub>

<br />

<img src="docs/assets/real_showcase_reel.gif" alt="REAL 7-scene physical & visual reverse-engineering HUD showcase" width="820" />

<sub>REAL executing 7 deterministic solvers locally on CPU (~230 ms mean latency): 48kHz ballistic bounce VAR ($e = 0.7509$), zero-hallucination 2-Opt shredded receipt puzzle, 50kHz CMOS rolling-shutter PWM oscilloscope, 8-frame silent viseme sheet, local ICAO ID photo relighting, archival B&W scratch repair, and 6-string guitar tablature — all with content-addressed `ev_<sha256>` provenance.</sub>

</div>

---

## Quickstart in 10 Seconds (Zero External API Keys Required)

All computation runs **100% locally** on your own machine using Node.js, Python 3 stdlib, and FFmpeg — no cloud uploads, no telemetry, and no external API keys required.

```bash
git clone https://github.com/chatjesus/rea-life.git
cd rea-life
npm install && npm run build

# 1. Launch Desktop + Mobile PWA Studio with scannable Terminal QR Code & Auto-HTTPS (iOS Safari live camera + 200Hz IMU)
npm run studio:tls

# 2. Verify production stdio MCP handshake, 22-tool progressive catalog & Python/FFmpeg bridges
npm run mcp:doctor

# 3. Register REAL into Claude Code, Codex, or Cursor (preview first with --dry-run)
node scripts/real.mjs setup --dry-run
node scripts/real.mjs setup --yes

# 4. Or run stateful Streamable HTTP MCP server (loopback + DNS-rebinding protected)
npm run mcp:http
```

> **Docker, Hugging Face Space & Glama Directory**: Run inside an isolated Linux container via [Dockerfile](Dockerfile) / [docker-compose.yml](docker-compose.yml), deploy a zero-install browser playground via [apps/hf-space/](apps/hf-space/README.md), or inspect REAL's 22-tool schema, quality score, and [MCP Inspector](https://glama.ai/mcp/inspector) preview on the **[Glama MCP Directory](https://glama.ai/mcp/servers/chatjesus/rea-life)**. To reproduce all 16 quantitative benchmark evaluations from our paper, run `npm run benchmark`.

---

## 15 Physical & Visual Reverse-Engineering Modules (22 MCP / CLI Tools)

| # | Module (`MCP / CLI`) | Physical Capability | Sensor Channels |
| :-: | :--- | :--- | :--- |
| **01** | `analyze_card_riffle` | **3-Panel Tabletop Card Kinematics**: Protruding insert localization, 4x cut-packet edge zoom, 48kHz riffle burst lock (stage-magic & physics study) | `120/240fps` Camera + `48kHz` PCM |
| **02** | `analyze_lip_kinematics` | **Silent Lip & Jaw Viseme Kinematics**: Frame-accurate aperture, jaw drop & 8-frame contact sheet for accessibility, archival silent film & dub-sync (fail-closed outside authorized contexts) | `24–60fps` Camera |
| **03** | `format_id_photo` | **Studio ID & Passport Photo Formatter**: Foreground portrait matte, left/right side-light equalization & ICAO 1-inch/2-inch/US Visa/EU Passport framing | Smartphone Camera |
| **04** | `restore_bw_photo` | **Archival B&W Restoration & Colorization**: Radius-2 ring-IQR scratch/dust inpainting, silver-halide S-curve recovery & spectral zone colorization | Macro Camera / Scan |
| **05** | `reconstruct_shredded_document` | **Shredded Document Puzzle**: Zero-hallucination ink-aware + outer-margin 2-opt TSP strip reconstruction | Overhead Macro Camera |
| **06** | `unwarp_document` | **8-DOF Homography Unwarp**: Detects skewed paper corners, solves exact DLT projective $\mathbf{H}$ & flattens uneven shadows | Camera + Optional LiDAR |
| **07** | `decode_rolling_shutter` | **30kHz Optical Oscilloscope**: Demodulates CMOS scanline readout into ~50kHz PWM flicker Hz & IEEE Std 1789-2015 eye-safety tier | CMOS Rolling Shutter (`14.8ms`) |
| **08** | `enhance_optical_forensics` | **Optical Deblur & Raking Relief**: Iterative Richardson-Lucy motion PSF deconvolution + raking-light faded receipt/indentation enhancer | Torch + `200Hz` Gyro IMU |
| **09** | `measure_rppg_pulse` | **Optical rPPG Signal Demo (Non-Medical)**: Wang POS color projection + zero-padded cardiac FFT (`45–180 BPM` + SNR dB; educational demo only) | RGB Camera (`24–30fps`) |
| **10** | `solve_room_solar_blinds` | **Room Solar Glare Raycaster**: NOAA solar elevation/azimuth + 3D window-to-desk blind drop calculator (`cm`) | LiDAR / Compass + Geometry |
| **11** | `reverse_guitar_tab` | **Guitar Performance to 6-String Tab**: 48kHz normalized autocorrelation pitch tracker + ergonomic fretboard ASCII tablature | `48kHz` Audio + Video |
| **12** | `trace_pen_kinematics` | **Hardware-Free Smart Pen**: Tracks upper pen-barrel lever motion + paper-scratch audio to reconstruct off-camera handwriting SVG | Camera + `48kHz` Mic |
| **13** | `solve_rigid_body_acoustics` | **3D Sports VAR & Rigid-Body Acoustics**: Solves bounce apex heights, restitution $e$, and offline rigid-body laboratory distributions | Camera + `48kHz` Audio |
| **14** | `analyze_vibro_acoustics` | **Everyday Acoustic Diagnostics**: Produce/tile tap resonance tomography (`Hz`), mechanical watch timegrapher (`BPH`, `s/day`), RPM | `48kHz` PCM Mic |
| **15** | `audit_privacy_exposure` | **Pre-Publish Media Privacy Shield**: Scans *your own* media for reflection glints, hand-motion exposure & low-strength pixelation; exports opaque black-box masks | Camera + Mic (Fail-Closed) |

---

## Visual Proof Gallery (100% Synthetic Benchmarks Rendered by REAL)

<table>
  <tr>
    <td><img src="docs/assets/reconstructed_shred_document.png" alt="Shredded document reconstructed in exact order" width="380" /><br /><sub><b>Shred Puzzle</b>: 5 shuffled strips restored 100% accurately</sub></td>
    <td><img src="docs/assets/unwarp_document_hud.png" alt="8-DOF Homography document unwarp" width="380" /><br /><sub><b>8-DOF Homography</b>: Skew & phone shadow eliminated</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/optical_raking_relief_hud.png" alt="Raking-light faded notepad enhancer" width="380" /><br /><sub><b>Raking-Light Relief</b>: Reveals faint receipt/notepad impressions</sub></td>
    <td><img src="docs/assets/rppg_optical_pulse_hud.png" alt="71.7 BPM non-contact rPPG optical pulse demo" width="380" /><br /><sub><b>Optical rPPG Demo</b>: 71.7 BPM (SNR 15.2 dB) from synthetic video</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/room_solar_blinds_hud.png" alt="Room solar blind raycaster" width="380" /><br /><sub><b>Solar Blinds Raycast</b>: Exact 114.8 cm drop to clear desk glare</sub></td>
    <td><img src="docs/assets/guitar_tab_fretboard_hud.png" alt="Guitar video/audio to fretboard tab" width="380" /><br /><sub><b>Guitar-to-Tab</b>: Ergonomic 6-string fretboard & ASCII TAB</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/lip_kinematics_viseme_hud.png" alt="Silent speech lip & jaw viseme kinematics" width="380" /><br /><sub><b>Lip &amp; Jaw Viseme HUD</b>: 8-frame contact sheet + syllable &amp; bilabial wave</sub></td>
    <td><img src="docs/assets/bw_restoration_hud.png" alt="Archival B&W scratch inpainting and colorization" width="380" /><br /><sub><b>B&amp;W Restoration</b>: 627px scratches erased + tonal recovery &amp; colorize</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/assets/id_photo_compliance_hud.png" alt="Studio ID photo relighting and ICAO alignment" width="460" /><br /><sub><b>Studio ID Photo</b>: Portrait matte, side-light symmetry balance &amp; ICAO 1-inch/2-inch/Visa framing</sub></td>
  </tr>
</table>

---

## Architecture & Security Hardening

- **Content-Addressed Cryptographic Evidence (`src/domain/evidence.ts`)**: Immutable `ev_<sha256>` digests invariant to caller paths, separating `observed`, `derived`, and `inferred` facts with SI units and `±` uncertainty.
- **Single-Contract Dual-Projection (`src/contracts/`)**: 21 Zod `ToolContract` definitions (+ `discover_tools` = 22 catalog tools) power MCP tools, 1:1 CLI commands (`real <tool-name>`), and REAL Studio.
- **Hot-Cold Progressive Catalog (`src/server/ProgressiveToolCatalog.ts`)**: Advertises 6 hot session tools + `discover_tools` initially to save agent context, loading domain solvers on demand via `sendToolListChanged()`.
- **32 KiB Delivery Budget (`src/server/ToolResultDelivery.ts`)**: Retains full series at `real://evidence/{evidence_id}` with cursor paging via `inspect_physical_view`.
- **Defense-in-Depth Local Security ([SECURITY.md](SECURITY.md))**: Token required on every protected Studio route, strict same-origin Host/Origin anti-DNS-rebinding guards, `Content-Type: application/json` enforcement, sandboxed `/api/artifact` & `/api/analyze`, atomic `O_NOFOLLOW|O_NONBLOCK` manifest validation, HMAC-authenticated `python3 -I -B` compute bridge, and `0` npm audit vulnerabilities.
- **Native Pro Mobile Blueprint (`apps/mobile-pro/`)**: Expo + `react-native-vision-camera` + Swift `AVFoundation`/`CoreMotion`/`ARKit` (`RealSensorRecorder.swift`) for shutter-locked `240fps` & LiDAR `.real` bundles.

---

## Paper, `REAL-Bench-15` & Citation

Full formulations and evaluation tables are available in **[paper/PAPER_FULL.md](paper/PAPER_FULL.md)** (alongside camera-ready [arXiv LaTeX (`real_arxiv_preprint.tex`)](paper/real_arxiv_preprint.tex) and [JOSS (`paper.md`)](paper/paper.md) sources):
- **Analytical Ground-Truth Accuracy**: **16 / 16 (100%)** pass rate across `REAL-Bench-15` (`npm run benchmark`), **100%** `ev_<sha256>` deterministic hash invariance.
- **Zero-Dependency CPU Speed**: **230.8 ms** mean execution latency per solver using pure Python 3 stdlib + `ffmpeg` pipes.
- **Agent Context Efficiency**: **78.3%** initial MCP schema payload reduction via `hot-cold` progressive tool discovery (`12,266 B` → `2,666 B`).

```bibtex
@misc{real2026,
  title        = {REAL: Deterministic Physical-World Evidence Grounding for Multimodal Agents via Commodity Smartphone Sensors},
  author       = {{REAL Contributors (chatjesus)}},
  year         = {2026},
  howpublished = {\url{https://github.com/chatjesus/rea-life}},
  note         = {Open-source MCP & CLI physical sensor microkernel, v1.0.0}
}
```

---

## Responsible Use & Legal Notice

See [DISCLAIMER.md](DISCLAIMER.md) and [SECURITY.md](SECURITY.md). REAL enforces fail-closed scope guardrails in code (`audit_privacy_exposure` restricts to `self_audit`; `analyze_lip_kinematics` blocks `unauthorized_context`). Built strictly for lawful physics education, personal diagnostics, archival restoration, accessibility research, and pre-publish media self-review. Not affiliated with or endorsed by any third-party trademark owners.
