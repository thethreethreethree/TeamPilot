# BUILD - Imported lines stay as imported, cash has one definition and schedules keep their day

### finance-lines-cash-schedules
read-path: fin_bank_transactions fin_card_transactions fin_cash_today fin_report_schedules
write-path: fin_report_schedules anchor_day and next_run_on, fin_report_deliveries