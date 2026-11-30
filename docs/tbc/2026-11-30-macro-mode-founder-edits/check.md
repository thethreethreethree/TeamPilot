# CHECK - Macro Mode founder edits (E1-E7)

## Commands

```
npx vitest run yesterdayMetrics, day route metrics, SessionDetailView macroEdits (live trimmed; transcript after; back to Recordings; macro off unchanged), RemoteCallsHome (Calls = calling; Recordings list), RemoteSalesShell (four macro tabs), prospectToo → passed
npm run check → gates the commit
```

## Findings

1. The space in "prospect too" was already in the source as plain JSX text yet rendered without it in the founder's screenshots; the cause wasn't found by reading, so the space is written out explicitly ({" "}), which no whitespace handling can drop.

No findings left open at build time.
