# BUILD - The public Care demo and sales practice demo stop at a stored daily ceiling of 300 replies each

### public-demo-daily-ceiling
read-path: ai_usage count by engine, company_id null, last 24 hours
write-path: ai_usage rows now carry care_demo_ask or sales_demo_roleplay