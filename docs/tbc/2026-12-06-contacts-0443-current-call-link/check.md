# CHECK - A contact taken off a call is no longer readable through it; 'Not them' is remembered

## Commands

```
Rolled-back production probe as a signed-in user, before/after: taken-off true->false, on-call true, back-on true, creator true; after db:apply the live policy gives the 0443 result. rls:audit printed 'Every table has RLS enabled'; verify:live 36/36. Tests: contacts route 5/5, CallContacts render 4/4, contactVisibility.sql 2/2; mutations caught: route ignores decided rows, client does not save Not them, newer-row test reversed. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

F3 fixed for calls. Deal branch left open (Engage dependency), recorded.

No findings left open at build time.
