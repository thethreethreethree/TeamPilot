# CHECK - RSS phase 19b: Theme Spotter — ask a question, get themes with the lines behind them (0424; F14.1, F14.2, F14.5)

## Commands

```
npm run db:apply 0424 → verify:live 35/35; chk0424 (rolled back): plain delete refused, manager reads, rep can't, rss_erase_sessions removes the result; themeSpotter (5), themes route (3), ThemeSpotter render (2); invariant/rls/reachability audits clean; npm run check → passed
npm run check → gates the commit
```

## Findings

Audits flagged the allowlist entries a new route and erasure step need, and a failed tracker read shown as empty — all resolved.

No findings left open at build time.
