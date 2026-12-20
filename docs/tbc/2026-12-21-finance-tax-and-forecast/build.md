# BUILD - The tax report nets credit notes and the cash forecast counts each bill once

### finance-tax-and-forecast
read-path: fin_invoice_lines fin_credit_note_lines fin_bill_summary fin_payment_schedules fin_journal_lines
write-path: none, read-only views and a report function