# BUILD - A removed member API keys stop working; webhooks about a hidden call are held back

### api-key-maker-webhook-hides
read-path: authenticateApiKey reads profiles status by company and id; send-cron calls rss_call_hidden_for with OUTSIDE_READER
write-path: send-cron inserts a held webhook_attempts row