# CHECK - API reference - every public endpoint listed in Settings, tested against the route files

## Commands

```
apiReference.test.ts 4/4 (scan finds the routes; code->list; list->code; no duplicates). Mutation: deleting the todos entry fails 1 test. ApiKeysPanel.render.test.tsx 7/7 (new: one row per endpoint, the {id} read says 404, upload marked 'also uploads', filters shown; a 403 non-admin gets no panel and no reference). npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) The gap was discoverability: E19's filters existed only in code. (2) The drift test makes a new route without a reference entry fail CI, so the reference stays complete without anyone remembering it.

No findings left open at build time.
