# BUILD - A deal type playbook can be set back to the company default

### playbook-default
read-path: deal_playbooks_current drops a type whose latest row has key default
write-path: POST playbooks with key default and a dealType inserts a new row; no update or delete