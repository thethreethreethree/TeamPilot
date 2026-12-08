# BUILD - Reps find their sessions, set today's goal from the home card, and recordings send without a tap

### Tester feedback\nread-path: home -> GET day-target -> getOrFreezeDayTarget -> rep_day_target + latest rep_day_goal_choices.\nwrite-path: goal card -> POST rep-goal/today -> rep_day_goal_choices insert (RLS). record -> save -> runAutoSend(force) -> upload.
