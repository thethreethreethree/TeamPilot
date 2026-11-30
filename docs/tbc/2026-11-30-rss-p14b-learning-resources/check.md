# CHECK - learning resources on a low score; 14a review fixes

## Commands

```
npm run db:apply -- 0416, 0417 → applied; verify:live 35/35
probe (rolled back): a manager attaches (https and in-app); javascript: and http: refused; as someone else refused; a rep can't attach and can read; update/delete change nothing; 0417's policy live (needs a finished phone/video call)
npx vitest run elementResources, element-resources route, coaching-metrics, feedback, sales-coach components → passed
npm run check → gates the commit
```

## Findings

14a review, fixed here:
1. ?type didn't narrow requests, response time or by-rep rows — context lookup for requests outside the calls read.
2. The insert policy didn't require a finished phone/video call — 0417.
3. Paged reads over uuids could repeat a row — de-duplicated by id.

No findings left open at build time; an independent review of 14b/14c follows.
