# BUILD - Webhooks for pipeline deals: deal.created and deal.stage_changed

### Deal webhooks
write-path: remote_prospects insert / remote_prospect_events stage insert -> trigger -> rss_webhook_enqueue -> webhook_deliveries -> send-cron (signed) when the secret is set.
read-path: Settings - Webhooks lists WEBHOOK_EVENTS.
