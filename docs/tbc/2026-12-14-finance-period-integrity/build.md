# BUILD - Finance entries sit inside their period, period locks move only through the period actions, and finance reads fail loud and whole

### finance-period-integrity
read-path: fin_periods fin_accounts in triggers; finance lists paged
write-path: triggers on fin_journal_entries fin_journal_lines fin_bill_lines fin_periods