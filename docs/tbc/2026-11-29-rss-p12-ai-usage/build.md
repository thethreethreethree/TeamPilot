# BUILD - AI usage meter

### Meter
write-path: none (llmCall's ledger writes ai_usage as before).
read-path: GET /api/coach/remote/ai-usage (company admin) → rss_ai_usage_by_month (0403), paged, folded into months with feature names; AiUsagePanel on Protection.
