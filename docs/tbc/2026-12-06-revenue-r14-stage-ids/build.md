# BUILD - A deal's stage is a stage, not a spelling: renaming a stage keeps its deals in it

### Stage ids
read-path: deal_stage_lists -> rss_stage_key / rss_stage_label_now -> remote_prospects_current.stage_label, remote_prospect_events_now -> board, history, conversion, record.
write-path: editor -> POST /deal-stages {stages with ids} -> deal_stage_lists (check: ids once).
