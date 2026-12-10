# BUILD - The phone's pitches list updates by itself while a pitch is being analyzed

### Quiet re-read
read-path: pitches tab focused + a processing pitch -> setTimeout 15 s -> GET /api/coach/sales-session/report-card -> setPitches -> count +1 re-arms until none is processing or 40 reads; asserted in mobile tests/call-screen-sweep.test.ts.
write-path: none.
