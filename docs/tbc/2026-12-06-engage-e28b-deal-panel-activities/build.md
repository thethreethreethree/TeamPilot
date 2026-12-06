# BUILD - Deal panel shows emails, messages and meetings logged by other tools

### Deal panel activities
write-path: none new (POST /api/v1/activities, E28).
read-path: RemotePipeline deal panel -> GET /api/coach/remote/prospects/[pid] -> deal_activities (company_id, prospect_id; newest 100) -> activities -> Activity tab.
