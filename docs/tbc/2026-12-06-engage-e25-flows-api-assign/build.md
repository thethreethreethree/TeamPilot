# BUILD - Flows API: assign and unassign through a key with the 'flows' scope

### Flows API write
write-path: POST /api/v1/flows -> authenticateApiKey('flows') -> engage_enrolments insert (assign) or engage_activities 'remove' insert (unassign), service role pinned to the key's company; api_usage row per request.
read-path: engage_flows (company, is_company, live) + remote_prospects + contacts -> optedOutContacts -> insert; unassign: engage_enrolments -> engage_flows steps + engage_activities -> replayEnrolment/applyAction.
