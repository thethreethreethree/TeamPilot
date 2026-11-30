# CHECK - feedback given in person; fuller coaching metrics

## Commands

```
npm run db:apply -- 0415 → applied; verify:live 35/35
probe (rolled back): a manager over the rep inserts; as someone else, or naming the wrong rep, refused; the rep can't mark their own call; update/delete change nothing; the rep sees the mark; another company sees nothing
npx vitest run feedback, feedback-mark route, coaching-metrics, my-coaching, coaching-inbox, feedback-request, sales-coach components → passed
npm run check → gates the commit
```

## Findings

1. loadCoachingEvents read three tables unpaged (a capped read undercounts) — fixed here.

No findings left open at build time; an independent review follows.
