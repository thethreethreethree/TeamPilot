# CHECK - Hashtags in call comments

## Commands

```
npx vitest run commentTags (what a tag is; links keep every character; latest revision decides; ?tag= parsed and refused), search, remote-sales components → passed
npm run check → gates the commit
```

## Findings

1. The first tag pattern put '-' and '&' into a unicode character range — a syntax error on load. Caught by the test run; escaped.

No findings left open at build time.
