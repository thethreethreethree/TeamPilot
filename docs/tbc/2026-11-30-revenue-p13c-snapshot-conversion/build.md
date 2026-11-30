# BUILD - pipeline snapshot facts and stage conversion

### Snapshot
write-path: the nightly run writes amount, stage_label and close_date with each open deal's warnings (0413).
read-path: none new yet (a past day's pipeline can be read back from deal_warning_snapshots).

### Conversion
write-path: none.
read-path: POST /api/coach/remote/stage-conversion { ids } reads those deals' stage events through the caller's client and the company's stage list; StageConversion shows reached / went on / won.
