# CHECK - ground-up audit and hardening

## Commands

```
node scripts/verify-invariants-live.mjs → ALL 35 hold (212 migration-created rules live; share guard live)
npm run db:verify → 0406 clean, rolled back
node scratchpad/probes/p0406.mjs → rolled back on production: 8/8 viewers unchanged; a non-admin manager under admins-only: 52 hidden, sees 0; admin 0; signed-in can't call the count
curl production: robots, framing headers, share/embed switched off — as built
npm run check → gates the commit
```

## Findings

No findings left open from this build; the audit's open flags are on the record (docs/audits/2026-11-30-ground-up-audit-rss-revenue-batches.md) and in OPEN.md.
