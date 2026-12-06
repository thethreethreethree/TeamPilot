# BUILD - A flow step says when its contact was taken off the deal

### Contact off deal
write-path: none (the rep's existing remove action).
read-path: listEngage -> deal_contacts_current (deals in view) -> offDealAt -> StepCard notice.
