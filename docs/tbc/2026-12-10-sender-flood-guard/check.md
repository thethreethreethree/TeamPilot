# CHECK - The email flood guard counts a sender with hundreds of threads instead of reading 0

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; npm run invariant:audit 0 violations; senderAiReplies 4 + care inbound tests passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] The flood guard failed open for a many-thread sender; fixed. [OBSERVED] Its failed-read behaviour needs a founder decision.

No findings left open at build time.
