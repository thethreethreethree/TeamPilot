# BUILD - score visibility

### Setting
write-path: POST /api/coach/sales-session/score-visibility (company admin) appends score_visibility_settings; audited score.visibility_set.
read-path: GET for anyone in the company; ScoreVisibilityPanel on Sales Coach Settings and Remote Sales Protection.

### Enforcement
write-path: re-score reads "already scored" with the service role (company-pinned) and refuses a caller the score is hidden from; a correction by a manager the score is hidden from is refused; alerts carrying a score go only to a rep who may see it.
read-path: the six score tables' select policies call rss_score_visible(auth.uid(), …); the leaderboard, dispute queue and correction ask rss_visible_pitch_ids; a rep's board counts only scorecards whose reps see their own; the score panel shows a badge, or "scored, hidden from you".
