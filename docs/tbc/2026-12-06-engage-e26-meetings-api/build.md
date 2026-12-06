# BUILD - Meetings API: book a deal's next call through a key with the 'meetings' scope

### Meetings API
write-path: POST /api/v1/meetings -> authenticateApiKey('meetings') -> eventValue('next_call') -> remote_prospect_events insert (service role, company-pinned, actor = key's maker); api_usage row per request.
read-path: remote_prospects (company, id) -> insert; consumers read remote_prospects_current.next_call_date as before.
