# BUILD - Ask about a deal also reads the deal's record

### Ask with the deal's record
read-path: deal panel Brief tab -> AskCalls(dealId) -> POST /api/coach/remote/ask {prospectId} -> loadDealRecord(caller's client) -> askCoach/askCoachDeep(record) -> answer + recordIncluded.
write-path: unchanged (askCoach saves the chat as before).
