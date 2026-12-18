# Changelog

All notable changes to `rea-life` (`REAL`) are documented here.

## [1.0.0] — 2026-12-17

### Added
- **Inward-Flowing Clean Architecture & Evidence Engine**: Content-addressed `ev_<sha256>` `PhysicalEvidence` records, `observed`/`derived`/`inferred` epistemic tiers, `32 KiB` inline delivery budget with `real://evidence/{id}` retention and `inspect_physical_view` cursor paging, and `hot-cold` `ProgressiveToolCatalog` (`22` total MCP tools).
- **Smartphone-First Sensor Pairing & REAL Studio PWA**:
  - `real studio --tls` & `real pair --tls` with auto-generated SAN local HTTPS certificates, scannable Terminal Unicode + Cyan SVG QR codes, WebSocket live HUD push, `.real` multi-sensor capture bundle ingestion (camera + 48kHz WAV + 200Hz IMU + LiDAR metadata), and magic-byte image sniffing.
  - Unified Desktop + Mobile installable PWA (`apps/studio/`), Mobile Sensor Probe (`apps/web-camera-pair/`), and runnable Expo native companion (`apps/mobile-pro/` + `RealSensorRecorder.swift`).
- **All 15 Deterministic Physical & Visual Solvers (Zero-Dependency Python 3 + FFmpeg Bridge)**:
  1. `analyze_card_riffle` — 3-panel card shuffle forensics (protruding insert localization + 4x cut packet zoom + 48kHz riffle burst sync).
  2. `analyze_lip_kinematics` — Silent video lip/jaw viseme kinematics & 8-frame contact sheet (fail-closed on `unauthorized_context`).
  3. `format_id_photo` — Studio ID & passport photo reconstruction (foreground matte, side-light equalization, ICAO 1-inch/2-inch/US Visa/EU Passport framing).
  4. `restore_bw_photo` — Vintage B&W scratch/dust IQR inpainting, silver-halide S-curve recovery & spectral colorization (3-panel HUD).
  5. `reconstruct_shredded_document` — Zero-hallucination ink-aware 2-opt TSP strip reconstruction.
  6. `unwarp_document` — 8-DOF Direct Linear Transform projective homography deskew & shadow flattener.
  7. `decode_rolling_shutter` — 30kHz CMOS scanline PWM flicker & IEEE 1789-2015 oscilloscope.
  8. `measure_rppg_pulse` — Contactless Wang POS optical heart-rate radar (BPM & SNR).
  9. `enhance_optical_forensics` — Richardson-Lucy directional PSF motion deblur & raking-light notepad relief.
  10. `trace_pen_kinematics` — Off-camera hardware-free smart-pen handwriting SVG reconstruction.
  11. `solve_rigid_body_acoustics` — 3D sports VAR bounce height / restitution solver & offline dice-cup physics posterior.
  12. `solve_room_solar_blinds` — NOAA astronomical solar elevation & 3D window-to-desk blind drop raycaster.
  13. `reverse_guitar_tab` — 48kHz autocorrelation pitch + ergonomic 6-string ASCII guitar tablature.
  14. `analyze_vibro_acoustics` — Acoustic tap tomography, mechanical watch timegrapher (28,800 BPH), and RPM tachometer.
  15. `audit_privacy_exposure` — Pre-publish reflection, hand-motion & low-strength pixelation self-auditor (fail-closed).
- **Multi-Client Plugins, Streamable HTTP MCP & Docker**:
  - `real mcp` (stdio), `real mcp --http` (stateful Streamable HTTP MCP), `real mcp doctor`, `real setup` (Claude Code / Codex / Cursor), `real catalog`, `.claude-plugin`, `.codex-plugin`, `.cursor-plugin`, `server.json`, Cloudflare Worker Markdown twin (`website/worker.mjs`), and `Dockerfile` + `docker-compose.yml`.

### Security (hardened after three independent QA agent passes)
- Gateway: the pairing token is now required on every protected route even from loopback; Host/Origin DNS-rebinding and cross-site checks (`REAL_STUDIO_ALLOWED_HOSTS`); `POST` requires `application/json`; `/api/analyze` restricted to analysis tools, contract-validated, and sandboxed paths (fixes a LAN token-disclosure bypass and a local-web-page CSRF/DNS-rebinding chain).
- `/api/artifact`: `realpath` before containment; refuses FIFOs, devices and hard links.
- `.real` bundles: lexical containment, per-component `lstat` with symlinks refused, regular-file and hard-link checks for streams **and** `manifest.json`; error messages never echo file bytes or key names (fixes path traversal, existence oracles, FIFO hangs and content leaks).
- HTTP MCP: Host/Origin DNS-rebinding protection with same-port Origin (`REAL_MCP_ALLOWED_HOSTS`, `REAL_MCP_ALLOWED_ORIGINS`), idle-session reaping that respects in-flight calls, and a concurrent-session cap.
- CLI: rejects unknown flags, extra positionals, single-dash junk, `__proto__` keys, positional/flag conflicts, and inverted `riffle_window_sec`.
- Packaging: strict `files` whitelist (no `__pycache__`, `.pyc`, session or capture artifacts); bridge runs with `-B`.
- Dependencies: `zod` 3 → 4 and `vitest` 3 → 5; `npm audit` reports 0 vulnerabilities (prod and dev).
