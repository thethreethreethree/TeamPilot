# CHECK - Reps find their sessions, set today's goal from the home card, and recordings send without a tap

## Commands

```
sql-harness claim 9 (own insert, second choice, other rep refused, next week refused, zero refused, append-only as reader and as owner, peer can't read, CEO can) passes; 0455 mutants (insert any rep, any date, select all, no-update rule, no-delete rule) each killed, the two rule mutants after an owner-level check was added. Route mutants (max, int, zero, tz ignored) killed; overlay tests 6/6 including a permission error that names the table being thrown rather than read as 'not migrated'. Phone: tsc, expo lint clean; npm test 1668/1668; follow-up sweep mutants (no follow-up, unforced sweeps chaining) killed after the second test was rewritten so its mutant could fail; mutants on basis list, basis line, decimals, zero, max drift, no reload, hourly retry, pause: each killed.
npm run check → gates the commit
```

## Findings

The overlay's first missing-table test matched any error naming the table, which would have shown a rep the manager's goal on a permission failure; narrowed to the real not-found codes and tested. The existing dayTargetData mock lacked .order/.limit and failed the first full check; extended. A save during a running sweep waited up to 90 s; now sent when that sweep ends.

No findings left open at build time.
