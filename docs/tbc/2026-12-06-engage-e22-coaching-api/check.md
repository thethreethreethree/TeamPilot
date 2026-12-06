# CHECK - Coaching API - per-manager coaching counts over 7/30/90 days, by the inbox's own rule

## Commands

```
publicApiCoaching.test.ts 4/4 (inbox rule: drafts and pre-period feedback don't count, pinned, no text; hidden calls never reach the count; bad days 400, no key 401; failed coaching read 500). Mutation: removing the hidden filter fails 1 test. apiReference drift test failed until the endpoint was listed, then passed. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) The E21 drift gate caught the new endpoint before it shipped unlisted - its first real catch. (2) The inbox counts within a manager's tree; the API counts the company - same rule, different scope, stated in the note.

No findings left open at build time.
