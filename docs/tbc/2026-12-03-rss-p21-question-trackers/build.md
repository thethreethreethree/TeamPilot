# BUILD - Phase 21: question trackers and the similar-tracker warning (F11.2)

### Trackers
write-path: POST trackers {kind:'smart', mode:'question', phrases:[q]} -> keyword_trackers.mode; check keyword_trackers_mode; guard refuses a mode change.
read-path: smartTrackerScan selects mode -> smartPrompt marks QUESTION.
