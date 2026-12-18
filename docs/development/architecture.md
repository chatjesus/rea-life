# REAL (`rea-life`) Architecture Reference

`rea-life` adapts the clean-architecture microkernel of `morluto/rea` from binary/software reverse engineering to physical-world multimodal forensics.

## Dependency Graph (Inward-Flowing)

```text
  src/cli/            src/server/           src/capture/
  (real CLI)      (Stdio + HTTP MCP)    (Studio PWA + Phone QR/TLS)
       \                 |                 /
        \                v                /
         +------> src/application/ <-----+
                  (PhysicalSession)
                    /           \
                   v             v
          src/contracts/    src/providers/
        (Zod ToolContracts) (HMAC Python Bridge)
                   \             /
                    v           v
                    src/domain/
          (PhysicalEvidence, CaptureBundle,
           AnalysisError, CanonicalDigest)
```

## Core Guarantees

| Layer | Responsibility | Invariant |
| :--- | :--- | :--- |
| `src/domain/` | Content-addressed `ev_<sha256>`, `.real` admission, typed `AnalysisError` | Zero external I/O or server imports; hash ignores caller paths |
| `src/contracts/` | Single Zod definition for 21 tool contracts (+ `discover_tools` = 22) | 1:1 parity across MCP schemas, CLI flags, and Studio `/api/tools` |
| `src/providers/` | `PrivateRuntimeRoot` (`0700`) + `python3 -I` + HMAC-SHA256 verification | Concurrency cap (`4`), timeout kill, 16 MiB stdout cap |
| `src/server/` | `ProgressiveToolCatalog` (`hot-cold` / `full`) + `ToolResultDelivery` | 32 KiB inline budget; overflows retain at `real://evidence/{id}` |
| `src/capture/` | Local LAN HTTP/HTTPS + WebSocket gateway + Terminal/SVG QR renderer | Token-gated LAN access, sandboxed `/api/artifact`, magic-byte sniffing |
| `bridge/` | 15 deterministic physics/optics/acoustics/vision solvers + Cyan HUD renderer | Pure Python 3 stdlib + `ffmpeg`/`ffprobe` pipes |
