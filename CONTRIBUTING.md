# Contributing to `rea-life` (`REAL`)

Thank you for helping turn smartphone cameras and sensors into an open, reproducible physical-world evidence engine!

## Architecture Rules (Read `AGENTS.md` First)

1. **Inward-Flowing Clean Architecture**:
   - `src/domain/` must stay pure (no imports from `providers/`, `server/`, `cli/`, `capture/`, or `application/`).
   - `src/contracts/` defines the single Zod schema + metadata source of truth projected to both MCP tools and `real <command>` CLI subcommands.
2. **Deterministic, Content-Addressed Evidence**:
   - Every solver must return structured `measurements` with explicit `epistemic_tier` (`observed`, `derived`, or `inferred`), SI units, and `uncertainty.plus_minus`.
   - `evidence_id` (`ev_<sha256>`) must remain invariant to caller-specific filesystem paths.
3. **Zero-Dependency Python Bridge**:
   - Solvers in `bridge/` run exclusively on Python 3 standard library + `ffmpeg`/`ffprobe` pipes so `npx rea-life` works reliably across macOS, Linux, and Python 3.12–3.15 without fragile binary wheels.
4. **Authorized-Use Guardrails**:
   - Keep every solver strictly within lawful educational, archival, diagnostic, accessibility, and self-review boundaries. Unauthorized scopes must fail closed with `privacy_guardrail_refused`.

## Adding a New Physical Solver

1. Implement the solver function in `bridge/solvers_*.py` returning `{ result, measurements, raw_series, limitations, unknowns }` and a visual proof HUD PNG via `hud_canvas.py`.
2. Register the operation in `bridge/engine.py` (`DISPATCH_TABLE`).
3. Define a `ToolContract` in `src/contracts/toolContracts.ts` and wire execution in `src/application/PhysicalSession.ts`.
4. Add a deterministic synthetic benchmark fixture in `scripts/generate-examples.py`, wire its preset in `apps/studio/index.html`, and add an assertion in `tests/rea-life.test.ts`.
5. Run the full verification suite before opening a PR:

```bash
python3 scripts/generate-examples.py
npm run typecheck
npm run build
npm test
node scripts/real.mjs mcp doctor --json
```
