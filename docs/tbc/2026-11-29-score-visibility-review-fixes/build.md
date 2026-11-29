# BUILD - score visibility review fixes

### Decision
write-path: none.
read-path: rss_score_visible_on (0402) decides; rss_pitch_visible names a call's scorecard from its channel, rss_pattern_visible a pattern's from its rubric version; the six score policies and the patterns and pattern_events policies call them; only the service role may ask about someone else; the answer is never null.

### Scoring
write-path: scoreSession's already-scored read is company-pinned with the service role (finalize, relabel, attribute can't replace a hidden score); a first score the caller can't see returns no numbers.
read-path: GET pitch-score returns the call's scorecard setting for the badge; companyVisibility reads each scorecard's latest row on its own.

### Around the score
write-path: recordings comment and share refused on a score the manager can't see.
read-path: Ask says "no score you can see" instead of "not scored".
