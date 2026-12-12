# BUILD - Gong gap C-FCST-06: each company edits its forecast categories (0462)

### deal board and forecast board
read-path: deal_category_list_current (security invoker, company).
write-path: deal_category_lists insert (managers, RLS); remote_prospect_events forecast_category with label.
