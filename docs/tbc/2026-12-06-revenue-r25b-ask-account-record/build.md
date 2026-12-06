# BUILD - Ask about an account also reads the account's record; account to-dos use the shared closed verdict

### Ask with the account's record
read-path: account page -> AskCalls(accountId) -> POST /api/coach/remote/ask {accountId} -> loadAccountRecord(caller's client, accountDetail) -> askCoach(record, ACCOUNT RECORD).
write-path: unchanged.
