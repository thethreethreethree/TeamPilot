# BUILD - The accounts list filters by renewal due, churned customers and won value, and the filters save with a tab

### account-segments
read-path: remote_prospects_current and remote_prospect_events_now through the caller client.
write-path: account_list_views by the existing route.
