# CHECK - Phase 18 review fixes: objections stored once, Read recent calls walks on, the Board's All lists every deal

## Commands

```
npm run db:apply -- 0422 → applied, verify:live 35/35; probe chk0422 (rolled back) → index unique, duplicate refused 23505, other type allowed; npx vitest run remote-sales, coach/remote, objections → 831 passed; npm run check → passed
npm run check → gates the commit
```

## Findings

Duplicate objections under concurrency; Read recent calls stalled and could double-pay; non-sales calls read; tile state after All; All hid closed deals (pre-existing, found by the new test).

No findings left open at build time.
