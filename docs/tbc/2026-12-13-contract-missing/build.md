# BUILD - Gong gap C-DEAL-26: owners are told when a deal is past a stage that needs a contract and has none

### contract-missing
read-path: the pipeline reader with the contract fact; the company stage list with the service role in the nightly job.
write-path: contract events through the deal route as the caller; manager_notifications contract_missing.
