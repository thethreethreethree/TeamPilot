# CHECK - Erasure deletes the deal and account briefs that name the customer, and shows them first

## Commands

```
sql-harness claim 10 (plain delete refused outside erasure; find lists exactly the matching deal and account brief; erase deletes those two, case-insensitive, keeps the non-matching one and another company's; records completion; refuses a repeat and another company's request; rss.erasure left off) passes, 10 claims. 0456 mutants: any company, no account delete, case-sensitive match, repeat allowed, other company's request, no completion, find lists all: each killed. Route vitest 40/40, Protection render 10/10; route and UI mutants (never complete, briefs-only refused, find hides briefs, failure ignored, total ignores briefs, empty state ignores briefs) each killed.
npm run check → gates the commit
```

## Findings

The gap was real by construction [INFERRED]: a deal or account brief reads the deal's contacts as well as its calls. The first full check failed on the invariant audit's AMD-014 condition-5 guard (a second path into erasure); 0456 is now a documented erasure extension in scripts/invariant-audit.mjs, in the same terms as 0409 and 0442.

No findings left open at build time.
