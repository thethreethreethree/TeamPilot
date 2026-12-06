# CHECK - Shared flows: a rep shares a personal flow with teammates, who can put their own deals' people through it

## Commands

```
npm run db:apply 0436 and 0437, verify:live 36/36 each. Rolled-back live probes (counts only, lock/idle timeouts set): 0436 — outsider, company flow, non-owner refused (P0001), self refused (23514), share makes it visible (0→1), update/delete no-ops, unshare hides it; 0437 — enrol before share refused (42501), after share ok, after unshare flow still readable (1) but usable=false and a new enrolment refused, no recursion error. route.share.test.ts 9/9; RemoteEngage.shareFlow.render.test.tsx 2/2. Mutations: dropping the GET usable filter fails 2 tests; dropping the agent-picker filter fails 1. rls:audit green with two allowlist entries. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) Pre-existing, fixed here: a manager viewing a rep's enrolment in the rep's personal flow couldn't read its steps (0377 policy) — 0437 covers it. (2) §2.2: the GET list filter mirrors rss_flow_usable_by_me term-for-term (company, owner, shared now) with a comment; the route test exercises the shared and no-shared branches [INFERRED: a DB function call per row from PostgREST would be the single source, at a cost; left as is]. (3) Shares read is capped at 1000/500 rows per caller; far above one rep's flows.

No findings left open at build time.
