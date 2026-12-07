# CHECK - The library signs every item's audio in one storage request instead of one per item

## Commands

```
npx vitest run the library route tests and signAssetUrls.test.ts: exit 0. Mutations after an unmodified baseline passed: refused path linked (survived first; the test now gives the refused entry a link so only the error check can reject it), no dedupe, request with nothing to sign, raw asset path sent — each made the tests exit 1. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

The route's per-item await predates today; today's phone screens made it hot.

No findings left open at build time.
