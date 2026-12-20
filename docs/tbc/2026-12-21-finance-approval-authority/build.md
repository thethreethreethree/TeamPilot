# BUILD - A delegate never approves past the delegator and only a CFO locks a period

### finance-approval-authority
read-path: fin_roles fin_approval_delegations fin_po_lines fin_periods
write-path: fin_purchase_orders status and approved_by, fin_periods status