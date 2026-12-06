# BUILD - Agents can add a deal's contacts to a flow

### Agent add_to_flow
write-path: agent run -> addToFlow -> engage_enrolments insert (service role, created_by = the agent's owner, rep = the deal's rep; 0377 trigger checks company, rep and a live flow).
read-path: engage_flows (canUseFlow) -> deal_contacts_current (not removed, role) -> optedOutContacts (engage_enrolments + engage_activities opted_out) -> insert; RemoteEngage editor reads /api/coach/remote/engage/flows.
