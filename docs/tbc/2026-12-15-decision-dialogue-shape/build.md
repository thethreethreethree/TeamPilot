# BUILD - The System response in a decision dialogue is checked before it is shown or saved, so the card can no longer crash

### decision-dialogue-shape
read-path: stored responses read through storedDecisionDialogue
write-path: the in-thread respond route saves only a reply that passes parseDecisionDialogue