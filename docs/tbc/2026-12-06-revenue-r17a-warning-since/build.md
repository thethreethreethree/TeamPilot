# BUILD - Each deal warning says how long it has been on the nightly record

### Warning since
read-path: deal panel Warnings tab -> useWarningSince -> GET /prospects/:pid/warning-history (caller's client, deal_warning_snapshots RLS) -> warningSince(current reasons, days, today) -> SinceLine.
write-path: none (the nightly job in revenue/daily.ts already writes the snapshots).
