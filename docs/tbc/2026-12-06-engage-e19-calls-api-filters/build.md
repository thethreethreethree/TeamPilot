# BUILD - Calls API: filter the list by time and rep, and read one call

### Calls API filters + one call
write-path: none new — both reads are read-only; the only API write (POST /api/v1/calls upload) is unchanged.
read-path: key -> authenticateApiKey(read) -> callFilters -> coaching_sessions (gte/lt started_at, eq agent_id, eq company_id) -> list.
read-path: /api/v1/calls/{id} -> uuid check -> hide verdict -> coaching_sessions (company, id, phone/video) -> deal link + latest stats (both company-pinned) -> one call.
