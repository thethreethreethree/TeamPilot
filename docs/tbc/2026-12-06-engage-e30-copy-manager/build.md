# BUILD - Flow email steps can CC or BCC the rep's manager

### Copy the manager
write-path: Flows editor -> POST /engage/flows (StepZ copy) -> checkSteps -> engage_flows insert (0441 check).
read-path: GET /engage/enrolments -> listEngage(managerEmails) -> profiles (company) -> auth.admin.getUserById -> TodayItem.copy -> mailto cc/bcc.
