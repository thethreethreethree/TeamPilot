# CHECK - Ask anyone above you - a rep picks who in their reporting line gets the feedback request

## Commands

```
feedback-request route.test.ts 14/14 (new: pick manager's manager stored + bell, every profile read company-pinned; peer refused 400 no insert no bell; no manager + named recipient refused; GET gives the rep the chain and a manager none; a loop stops the walk). FeedbackRequest.ask.render.test.tsx 2/2 (picker defaults to the direct manager and sends the higher pick, request names them; one manager -> no picker, no recipientId). npm run check exit 0 (23:06Z): 1140 files, 7985 tests passed.
npm run check → gates the commit
```

## Findings

(1) The DESIGNED tags in 02-FEATURE-MENU were stale for 59 rows; corrected. (2) The inbox and bell already handled a named recipient, so the gap was only the choice and its validation.

No findings left open at build time.
