---
title: 'REAL (rea-life): Deterministic Physical-World Evidence Grounding for Multimodal AI Agents via Commodity Smartphone Sensors'
tags:
  - TypeScript
  - Python
  - Model Context Protocol
  - computational photography
  - acoustics
  - computer vision
  - smartphone sensors
authors:
  - name: REAL Contributors (chatjesus)
    affiliation: 1
affiliations:
  - name: Open-Source Systems & Computational Sensing Contributors
    index: 1
date: 21 December 2026
bibliography: references.bib
---

# Summary

**REAL** (`rea-life`, `v1.0.1`) is an open-source, local-first physical-world reverse-engineering and sensor-diagnostics toolkit that connects commodity smartphone sensors—high-frame-rate video, CMOS rolling-shutter scanlines, uncompressed $48\text{ kHz}$ LinearPCM audio, $200\text{ Hz}$ 6-axis IMU streams, and LiDAR metadata—to AI agents and human analysts through a single Model Context Protocol [@mcp2025] server, 1:1 CLI (`real`), installable PWA workspace (`REAL Studio`), and zero-install client-side browser laboratory (`https://chatjesus.github.io/rea-life/`). Every physical or visual analysis emits a content-addressed `PhysicalEvidence` record (`ev_<sha256>`) invariant across distinct output directories, stratified into `observed`, `derived`, and `inferred` epistemic tiers with SI units, explicit `±` uncertainty bounds, explicit `insufficient_signal` / `null` failure contracts, and rendered Cyan HUD visual proof artifacts.

# Statement of Need

Vision-language models (VLMs) frequently hallucinate or alias sub-frame physical phenomena when reasoning directly over compressed $24$–$30\text{ fps}$ video clips. Tasks such as predicting the 4th impact millisecond of a bouncing ball from three audio peaks ($1.5\text{ ms}$ error), measuring $480\text{ Hz}$ display PWM flicker against IEEE Std 1789-2015 [@ieee1789], calibrating mechanical watch escapements ($28,800\text{ BPH}$), or reassembling shredded documents without fabricating text pixels require deterministic signal processing and geometric optimization rather than generative guessing.

Inspired by the clean-architecture binary reverse-engineering microkernel of REA [@rea2026], `rea-life` fills the gap between consumer smartphone sensors and agentic tool use:

1. **Single-Contract MCP & CLI Architecture**: 21 Zod tool contracts (+ `discover_tools` = 22 catalog tools) project identically to `stdio` MCP, stateful Streamable HTTP MCP, CLI subcommands, and `REAL Studio`, with idempotent client configuration (`real setup --yes`) for Claude Desktop, Claude Code, Cursor, and Codex (`~/.codex/config.toml`).
2. **Context-Efficient Progressive Discovery**: Measured directly over live stdio `tools/list` serialized JSON wire bytes, REAL's default `hot-cold` catalog reduces initial schema overhead by **74.7%** ($24,040\text{ B}$ across 21 tools $\to 6,088\text{ B}$ across 7 initial tools; $7,343\text{ B}$ after loading one solver via `notifications/tools/list_changed`), while a $32\text{ KiB}$ inline budget retains large time-series at `real://evidence/{id}` for cursor pagination.
3. **Zero-Dependency Deterministic Compute Bridge & Honest Failure States**: All 15 solvers—spanning ballistic bounce kinematics, CMOS rolling-shutter oscilloscopes, Wang POS optical pulse projection [@wang2017pos], Richardson-Lucy deconvolution [@richardson1972bayesian; @lucy1974iterative], 2-Opt strip reconstruction [@croes1958method], 8-DOF homography deskewing [@hartley2004mvg], NOAA solar glare raycasting [@reda2004solar], ISO/IEC 19794-5 ID photo formatting [@iso19794_5], archival B&W scratch inpainting, silent viseme kinematics, and pre-publish media self-auditing—run exclusively on the Python 3 standard library and `ffmpeg` pipes (`223.8 ms` mean / median CPU latency and `16/16` cross-directory SHA-256 hash invariance across `REAL-Bench-15`). Silent fallback defaults are explicitly prohibited and guarded by negative regression tests rejecting silence, single impacts, flat gray images, and uniform RGB video.
4. **Defense-in-Depth Local Security**: Includes token-authenticated LAN/HTTPS pairing, strict same-origin DNS-rebinding guards, atomic `O_NOFOLLOW | O_NONBLOCK` bundle validation, fail-closed authorized-use boundaries, and 42 automated tests running in continuous integration.

# References
