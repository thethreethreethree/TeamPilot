# CHECK - An invite link is checked before anyone signs up

## Commands

```
npx vitest run src/lib/team/__tests__/inviteStatus.test.ts src/app/api/team src/app/invite exit 0; npx tsc --noEmit exit 0; web full PGHOST=localhost PGPORT=5433 npm run check (see commit).
npm run check → gates the commit
```

## Findings

[OBSERVED] A dead invite link let a person create an account before saying it was dead.

No findings left open at build time.
