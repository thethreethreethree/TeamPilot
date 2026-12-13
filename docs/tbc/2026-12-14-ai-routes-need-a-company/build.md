# BUILD - AI routes refuse a user with no company; the KPI cron rotates; digests skip removed members; finance cron counts record errors

### ai-routes-need-a-company
read-path: profiles company_id and status, kpi_snapshot agent_id and computed_at
write-path: none new; kpi_snapshot rows as before