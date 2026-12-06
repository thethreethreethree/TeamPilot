# CHECK - Ask about an account also reads the account's record; account to-dos use the shared closed verdict

## Commands

```
askCoach, AskCalls render, revenue lib tests, ask route: 173/173. Mutations caught (7/7): old to-do regex, calls let into the record window (caught after strengthening the test - first run survived), overflow not counted, hidden account as empty record, both ids allowed, account labelled as deal, account not sent. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

accountDetail's to-do 'done' was its own regex, not isTaskClosed: Cancelled to-dos showed as open on every account timeline. Fixed here. The live check also showed the model adding a currency the data does not hold; ruled out in the prompt.

No findings left open at build time.
