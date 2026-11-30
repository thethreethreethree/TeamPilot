# BUILD - Search depth: more filters, scorecard filter, tracker window and stages

### Search (16a, 16b)
write-path: none.
read-path: runCallSearch narrows by deal (remote_prospect_calls) or account (its deals), standing comments (latest revision not removed; any or sent), then filters by length (conversationDurationSeconds), the newest stats (monologue, interactivity, patience) and the rubric version of the call's score; all through the caller's client.

### Tracker window and stages (16c, 0420)
write-path: POST /api/coach/remote/trackers stores within_last_seconds / window_percent+window_from / stages (one window at most; scopeError), immutable by the guard.
read-path: trackerScan and smartTrackerScan keep hits inside windowAllows on the call's length, and skip a staged tracker unless the deal was at a listed stage when the call started (stageAtCall); the preview does the same (stagesAtCalls, one batched read); transcripts read paged.
