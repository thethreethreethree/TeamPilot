# CHECK - Erasure renames only the contacts still on the erased calls

## Commands

```
Rolled-back production probe on synthetic rows (session, two contacts, one linked, one linked then unlinked, an erasure request): live 0428 renamed 2, 0442 in-transaction renamed 1; after db:apply the live function renames 1. verify:live 36/36. eraseContacts.sql.test 2/2; mutation caught (drop 'and linked'). npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

F1 (fixed here): erasure blanked contacts taken off the erased calls. F2 (left open, reason): a persisted 'Not them' on E33's suggestion would add linked=false rows, which also grant the contact's visibility to anyone who can see the call (contacts_select checks any call_contacts row) — so it is not built on that table. Invariant 38 stopped 0442 until it was named as an extension of the one door — the audit worked as designed.

No findings left open at build time.
