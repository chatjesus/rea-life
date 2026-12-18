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
date: 18 December 2026
bibliography: references.bib
---

# Summary

**REAL** (`rea-life`) is an open-source, local-first physical-world reverse-engineering and sensor-diagnostics toolkit that connects commodity smartphone sensors—high-frame-rate video, CMOS rolling-shutter scanlines, uncompressed $48\text{ kHz}$ LinearPCM audio, $200\text{ Hz}$ 6-axis IMU streams, and LiDAR metadata—to AI agents and human analysts through a single Model Context Protocol [@mcp2025] server, 1:1 CLI (`real`), and installable PWA workspace (`REAL Studio`). Every physical or visual analysis emits a content-addressed `PhysicalEvidence` record (`ev_<sha256>`) invariant to local file paths, stratified into `observed`, `derived`, and `inferred` epistemic tiers with SI units, explicit `±` uncertainty bounds, and rendered Cyan HUD visual proof artifacts.

# Statement of Need

Vision-language models (VLMs) frequently hallucinate or alias sub-frame physical phenomena when reasoning directly over compressed $24$–$30\text{ fps}$ video clips. Tasks such as measuring $480\text{ Hz}$ display PWM flicker against IEEE Std 1789-2015 [@ieee1789], computing ballistic bounce heights and restitution from sub-millisecond impact intervals, calibrating mechanical watch escapements ($28,800\text{ BPH}$), or reassembling shredded documents without fabricating text pixels require deterministic signal processing and geometric optimization rather than generative guessing.

Inspired by the clean-architecture binary reverse-engineering microkernel of REA [@rea2026], `rea-life` fills the gap between consumer smartphone sensors and agentic tool use:

1. **Single-Contract MCP & CLI Architecture**: 21 Zod tool contracts (+ `discover_tools` = 22 catalog tools) project identically to `stdio` MCP, stateful Streamable HTTP MCP, CLI subcommands, and `REAL Studio`.
2. **Context-Efficient Progressive Discovery**: A `hot-cold` catalog reduces initial MCP schema overhead by **78.3%** ($12,266\text{ B} \to 2,666\text{ B}$), while a $32\text{ KiB}$ inline budget retains large time-series at `real://evidence/{id}` for cursor pagination.
3. **Zero-Dependency Deterministic Compute Bridge**: All 15 solvers—spanning CMOS rolling-shutter oscilloscopes, Wang POS optical pulse projection [@wang2017pos], Richardson-Lucy deconvolution [@richardson1972bayesian; @lucy1974iterative], 2-Opt strip reconstruction [@croes1958method], 8-DOF homography deskewing [@hartley2004mvg], NOAA solar glare raycasting [@reda2004solar], ISO/IEC 19794-5 ID photo formatting [@iso19794_5], archival B&W scratch inpainting, silent viseme kinematics, and pre-publish media self-auditing—run exclusively on the Python 3 standard library and `ffmpeg` pipes (`221.5 ms` mean CPU latency across `REAL-Bench-15`).
4. **Defense-in-Depth Local Security**: Includes token-authenticated LAN/HTTPS pairing, strict same-origin DNS-rebinding guards, atomic `O_NOFOLLOW | O_NONBLOCK` bundle validation, fail-closed authorized-use boundaries, and 39 automated tests running in continuous integration.

# References
