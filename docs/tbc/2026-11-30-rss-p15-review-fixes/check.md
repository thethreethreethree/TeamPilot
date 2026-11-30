# CHECK - Phase 15 review fixes; private calls stay visible to managers

## Commands

```
npm run db:apply -- 0419 → applied; verify:live 35/35
probe (rolled back, staged non-admin manager and teammate): a private call is hidden from a plain teammate, not from the rep's manager or the rep; the manager reads the call and its private mark
npx vitest run skipped-calls, share-colleague, hidden route, auto-close cron → passed
npm run check → gates the commit
```

## Findings

Review findings 1-4 above and the founder's ruling (5), plus the missing NO_AUDIO writer (6) — all fixed here.

No findings left open at build time.
