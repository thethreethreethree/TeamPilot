# CHECK - Flows API: assign and unassign through a key with the 'flows' scope

## Commands

```
publicApiFlows.test.ts 10/10 (scope; pinned; company flow only; 404s; opt-out 409 and failed read 500; duplicate 409; bad body 400; unassign appends remove at the replayed step; ended 409). apiReference drift test passed with the new POST listed. Mutations: dropping the opt-out refusal fails 1 test; dropping the company-flow filter fails 1. npm run db:apply 0433 then verify:live 36/36; read-only probe: constraint allows 'flows', keeps 'upload'. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) The opt-out function made in E24 is now used by three paths (app, agent, API) — one rule. (2) The unassign path caps its activity read at 1000 and fails loud past it, the lesson invariant:audit taught in E24.

No findings left open at build time.
