# CHECK - Health redaction - the typed-email rule is linear again (was quadratic)

## Commands

```
redactHealth.test.ts 12/12 (new: 200k chars under 500 ms; typed emails removed after '(', with '+', with '-' and '_'). Mutation check: the old pattern fails the 200k test at 15070 ms. npm run check exit 0 (2026-12-05T23:01Z): 1139 files, 7978 tests passed.
npm run check → gates the commit
```

## Findings

(1) The 'flaky' test was catching a real quadratic rule. (2) The new 200k case has ~100x margin, so load no longer decides it.

No findings left open at build time.
