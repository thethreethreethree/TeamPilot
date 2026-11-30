# BUILD - Macro Mode founder edits (E1-E7)

### Call page (E1, E2, E5)
write-path: none.
read-path: with Macro Mode on, no CallAccessGrants / ShareWithColleague / PrivateCallToggle; a live call hides the transcript, tracker chips, Prep me, the deal link and contacts; a finished call's Macro page shows SessionTranscript under the three tabs and links back to Recordings.

### Start (E3, E4)
write-path: none.
read-path: both prospect sentences write the space out; the remote start buttons are full-width, tall, large, glowing.

### Recordings (E5)
write-path: none.
read-path: /dashboard/remote-sales/recordings lists calls (RemoteCallsList, the same /api/coach/sales-session/list read); Macro tabs Today · Pipeline · Calls · Recordings; Calls in Macro Mode is only Start a call.

### Yesterday's Metrics (E6)
write-path: none.
read-path: GET /api/coach/remote/day adds yesterdayMetrics (five rubric elements of yesterday's scored calls, out of 100) and nextMeeting (soonest booked call, its last brief's next_meeting), through the rep's own access; RemoteToday renders them under Yesterday with Start Knocking.

### Speed (E7)
write-path: none.
read-path: Macro tabs prefetch in full; remote-sales/loading.tsx shows at once on a switch.
