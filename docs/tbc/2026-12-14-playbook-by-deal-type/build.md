# BUILD - A company can set a deal playbook for each deal type, and a deal reads its own type playbook else the default

### playbook-set
read-path: src/lib/coach/remote/revenue/playbookSet.ts playbookFor and loadDealPlaybook
write-path: POST playbooks with dealType inserts a deal_playbooks row with deal_type; no update or delete