# BUILD - Digital interactions: outside tools log emails, messages and meetings on a deal; the account timeline shows them

### Digital interactions
write-path: POST /api/v1/activities -> authenticateApiKey('activities') -> zod strict body -> remote_prospects (company, id) -> deal_activities insert (service role, company-pinned, actor = key's maker, ref_hash = sha256(externalId)); api_usage row per request.
read-path: accounts/[aid] route -> accountDetail -> deal_activities (in this account's deals, newest 300, caller RLS) -> timeline item kind 'activity' -> RemoteAccount.
