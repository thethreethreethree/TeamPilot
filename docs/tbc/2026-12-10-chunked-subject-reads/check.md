# CHECK - Long id lists are split, and the coaching inbox fails loud instead of showing 0 s listened

## Commands

```
Web full PGHOST=localhost PGPORT=5433 npm run check exit 0; list route tests 24 passed; feedback tests 31 passed; coaching-inbox tests 8 passed.
npm run check → gates the commit
```

## Findings

[OBSERVED] Two reads could build a request too long to send; both split now. Every other .in(subject) read in src is chunked or bounded.

No findings left open at build time.
