# BUILD - Bank and card auto-match run again and reconciliation stays one to one

### finance-matching
read-path: fin_bank_transactions fin_journal_lines fin_card_transactions fin_expense_items
write-path: fin_reconciliation_matches, fin_card_matches, fin_bank_transactions status, fin_card_transactions status