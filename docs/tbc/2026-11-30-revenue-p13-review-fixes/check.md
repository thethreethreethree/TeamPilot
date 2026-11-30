# CHECK - phase 13 review fixes

## Commands

```
npm run db:apply -- 0414 → applied; verify:live 35/35
probe (rolled back): the live constraint accepts {category, reason} and refuses {reason} alone, {category} alone, {}, a string, an extra key, an unknown category; 0 category rows live
npx vitest run src/lib/coach/remote/revenue → 19 files, 102 tests passed
npm run check → gates the commit
```

## Findings

Review findings, all fixed here:
1. 0412 CHECK passed a value missing a key (NULL) — 0414.
2. One out-of-limit snapshot value failed the night's whole insert — clamps + row-by-row skip.
3. Co-owners had no categories for deals outside their tree — service-role read limited to co-owned ids.
4. Tie and first-seen order depended on read order — id tie-break; earliest-reach order.
5. Conversion table stale after a stage move; silent cap at 3,000 — key + notice.
6. CSV pace gap after quarter end — matches the board.

No findings left open.
