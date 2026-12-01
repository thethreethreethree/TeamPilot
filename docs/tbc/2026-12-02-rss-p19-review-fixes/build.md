# BUILD - Phase 19 review fixes: themes only for who can open every call; quotes read per call; no forever-running run; full tracker reads; bounded prompt

### Theme Spotter
write-path: unchanged.
read-path: GET ?id applies the every-call rule; quotes per call, customer lines only; status ages out after 10 minutes.
