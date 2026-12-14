# BUILD - The public API refuses a call it cannot record, transcribes a finalized call once, and stops counting throttled requests against the day

### public-api-honest-writes
read-path: audit_log, coaching_sessions, api_usage, companies, api_keys
write-path: coaching_sessions audio pointer only from empty, deal_activities ref_hash with source