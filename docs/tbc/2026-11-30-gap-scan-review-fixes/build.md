# BUILD - gap scan review fixes

### Limits
write-path: none new.
read-path: useRiskLimits forgets its cache on sign-in, sign-out and user change; the editor refuses a cleared box.

### Nightly and purge
write-path: a failed limits read skips the snapshots and gone-quiet agents only; close-date and next-call agents run.
read-path: the purge's library reads in chunks of 150, on library_items(session_id) (0408).
