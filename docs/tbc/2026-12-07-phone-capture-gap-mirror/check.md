# CHECK - The phone's 'customer's side wasn't captured' rule is run against the website's capture-gap rule

## Commands

```
npx vitest run mobileLogicMirrors 10/10; eslint and tsc clean. Mutations after an unmodified baseline passed: phone ignores caveat, phone accepts any caveat, website ignores caveat, a value import in the phone file: each killed.
npm run check → gates the commit
```

## Findings

The capture-gap copies agree today.

No findings left open at build time.
