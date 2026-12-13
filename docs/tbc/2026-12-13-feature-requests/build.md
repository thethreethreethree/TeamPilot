# BUILD - Gong gap C-CI-81: a rep flags a customer line on a call as a feature request, and the Market page lists them grouped

### feature-requests
read-path: feature_requests through the caller client, paged; RLS limits rows to calls the reader can open.
write-path: feature_requests rows inserted as the caller; erasure blanks titles through the 0488 trigger.
