# CHECK - Gong gap C-ENG-23: a do-not-contact flag on the contact (0465)

## Commands

```
npm run sql:harness (18 claims); db:verify then db:apply (verify:live 36/36); live probe: kind check has do_not_contact, shape check, clear policy RESTRICTIVE
npm run check → gates the commit
```

## Findings

[OBSERVED] check190 exit 0: 463 migrations, 18 claims, 1229 test files. Claim setup first lacked the deal link the manager needs to see the contact.

No findings left open at build time.
