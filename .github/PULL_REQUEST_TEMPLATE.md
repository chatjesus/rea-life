## Summary

- **What**:
- **Why**:

## Architecture & Quality Checklist

- [ ] `src/domain/` remains pure (zero imports from outer layers)
- [ ] Any new solver uses pure Python 3 stdlib + `ffmpeg` pipes and emits SI units, `epistemic_tier`, `±` uncertainty, and a Cyan HUD proof PNG
- [ ] Deterministic synthetic fixture added to `scripts/generate-examples.py` and asserted in `tests/rea-life.test.ts` (zero personal or third-party media committed)
- [ ] `npm run typecheck && npm run build && npm test && npm run benchmark` all pass
- [ ] Complies with [DISCLAIMER.md](DISCLAIMER.md) and [SECURITY.md](SECURITY.md)
