# CHECK - Calls API: filter the list by time and rep, and read one call

## Commands

```
publicApi.test.ts 23/23 (7 new: filters narrow and stay pinned; bad date / since>=until / bad repId -> 400, recorded, nothing read; no filters -> unchanged; one call fields + deal + latest stats, every read pinned, exact key set; hidden / unknown / non-id -> identical 404; no key 401 / no read scope 403 before any read; untranscribed -> stats null). Mutation: removing the hidden check fails 1 test. npm run check exit 0 (23:22Z): 1140 files, 7998 tests passed.
npm run check → gates the commit
```

## Findings

(1) The test mock's gte also catches the API usage counter, so filter assertions are narrowed to coaching_sessions. (2) Per-second limit is per key: each test request uses a fresh key id, as the audit tests do.

No findings left open at build time.
