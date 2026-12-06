# BUILD - AI assistants see a deal's logged activities

### MCP get_deal activities
write-path: none.
read-path: tools/call get_deal -> dealInCompany (+ last_reply_at, last_meeting_at) -> deal_activities (company, prospect, occurred_at desc, 20) -> {what, at, from}.
