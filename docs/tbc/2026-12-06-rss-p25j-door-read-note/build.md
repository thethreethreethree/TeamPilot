# BUILD - Door read note - an empty read says whether the model named nothing or the checks dropped it

### Door read note
write-path: backfillDueStats -> events(doorlog.stats_backfill result, payload.note {rep, given, kept, shape}).
read-path: production probes read payload.note to tell an empty model answer from dropped moments.
