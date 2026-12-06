# CHECK - Engage steps can say who is sending - {my_name} and {my_manager}

## Commands

```
flows.test.ts new case (fills both; null or blank -> [my_manager]; unknown {my_boss} left as typed). today.sender.test.ts 2/2 (rep and manager names filled; no manager -> [my_manager]; failed people read -> both gaps visible, the day still loads). Engage + day + enrolment suites 61/61. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) profiles carry no email, so 'CC my manager' cannot be built without an admin read of auth users; left as the open half of F24.3. (2) The filler leaves unknown {keys} as typed, so a typo is visible, not blanked.

No findings left open at build time.
