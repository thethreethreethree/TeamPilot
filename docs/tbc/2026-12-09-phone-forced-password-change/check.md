# CHECK - A rep added with the team password must set their own on the phone too

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0 (1204 files passed, 1 skipped; 8490 tests passed); set-password route tests 5 passed. Mobile: npm test 1717 passed, 0 failed; npx tsc --noEmit exit 0; npx expo lint 0 problems.
npm run check → gates the commit
```

## Findings

[OBSERVED] Security gap closed. [OBSERVED] Adding a rep needs no email (team password, pre-confirmed login), so the email-off production setting does not block onboarding.

No findings left open at build time.
