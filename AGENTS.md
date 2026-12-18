# Repository Guidelines (`AGENTS.md`)

## Architecture & Authority

`rea-life` (`REAL`) is a local-first physical-world reverse-engineering engine with 1:1 shared CLI and MCP workflows.

1. **Inward Dependency Flow**: `src/domain` → `src/contracts` → `src/providers` & `src/capture` → `src/application` → `src/server` & `src/cli`. Keep FFmpeg/Python IPC details inside `providers` and `bridge/`.
2. **Epistemic Honesty**: Distinguish `observed` sensor facts, `derived` deterministic math, and `inferred` probabilistic models. Always attach physical units, `uncertainty` (`plus_minus`, `basis`), and `limitations`. Never hallucinate pixels when reconstructing documents.
3. **Fail-Closed Authorized Use**: Keep privacy and media-review tools strictly scoped to authorized self-owned assets (`intended_action === "self_audit"`) and authorized accessibility/archival contexts (`intended_context !== "unauthorized_context"`).
4. **Token & Delivery Efficiency**: Keep `HOT_TOOL_NAMES` minimal so `ProgressiveToolCatalog` (`hot-cold`) avoids context bloat; cold domain tools load via `discover_tools`. Inline tool responses obey `ToolResultDelivery` (`32 KiB` default budget) and retain full series at `real://evidence/{evidence_id}`.

## Verification Gates

- `npm run typecheck`: strict TypeScript verification.
- `npm run build`: compile `dist/`.
- `npm test`: Vitest suite covering `ev_<sha256>` invariance, guardrails, physical solvers, phone gateway, and stdio MCP doctor.
- `node scripts/real.mjs mcp doctor`: end-to-end production stdio handshake & tool discovery check.
