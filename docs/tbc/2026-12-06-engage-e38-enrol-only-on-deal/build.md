# BUILD - Only people on a deal go into a flow on it, on every path

### Enrol only on deal
write-path: POST /engage/enrolments enrol | POST /api/v1/flows assign -> isOnDeal (deal_contacts_current, company-pinned) -> optedOutContacts -> engage_enrolments insert.
read-path: none new.
