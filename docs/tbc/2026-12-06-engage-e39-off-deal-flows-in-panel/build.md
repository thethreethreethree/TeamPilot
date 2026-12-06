# BUILD - The deal panel offers to take off-deal contacts out of their flows

### Off-deal flows in panel
write-path: OffDealFlows Take out -> POST /engage/enrolments {action:step, kind:remove} -> engage_activities append.
read-path: GET /engage/enrolments?prospectId -> listEngage offDealAt -> filter active/paused.
