# CHECK - Every company-role list in the phone app is checked against the database's admin_roles()

## Commands

```
npx vitest run mobileRoleMirrors 4/4. Mutations after an unmodified baseline passed: KPI list shortened, a new list added in a new phone file: each killed. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

All three phone copies match admin_roles() today.

No findings left open at build time.
