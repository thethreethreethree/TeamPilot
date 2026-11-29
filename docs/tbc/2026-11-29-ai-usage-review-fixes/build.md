# BUILD - AI usage review fixes

### Ledger attribution
write-path: call() records meterCompanyId on gate-free calls; transcribeSpeech records audio seconds when given a meter (door log, Care voice); every dissectCoachV5 call names its engine.
read-path: the meter (unchanged route) sums seconds before rounding; the panel keeps the latest request's months.
