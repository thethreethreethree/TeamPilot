# BUILD - A staged smart tracker reads back only calls at its stages

### Smart backfill stages\nread-path: POST/PATCH trackers -> queueSmartBackfill -> stagesAtCalls (staged only) -> after(): scanSmartTrackers.\nwrite-path: tracker_hits via the scan (unchanged).
