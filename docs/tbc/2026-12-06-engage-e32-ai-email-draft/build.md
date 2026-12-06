# BUILD - AI draft of a flow email from the deal's last call

### AI email draft
write-path: none (nothing stored).
read-path: POST /engage/draft -> engage_enrolments (caller) -> listEngage(prospect) -> remote_prospect_calls -> coaching_sessions newest (caller) -> askCoach(save:false) -> draftText -> StepCard textarea -> mailto/copy.
