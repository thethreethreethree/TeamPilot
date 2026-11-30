# CHECK - Share a call with a colleague

## Commands

```
npx vitest run share-colleague route (open-first; refusals; pinned grant; both told; own shares; only the sharer takes back), shared route, sales-coach components → passed
npm run check → gates the commit
```

## Findings

1. The shared-call route read the transcript unpaged — a long call was cut at 1000 lines. Fixed (paged).
2. The shared-call page said "by an admin" for every grant. Now names who shared it.

No findings left open at build time.
