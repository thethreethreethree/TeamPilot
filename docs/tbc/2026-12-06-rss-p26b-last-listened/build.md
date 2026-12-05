# BUILD - Last listened - the coaching inbox shows, per rep, when someone other than the rep last listened to one of their calls

### Last listened
read-path: coaching-metrics route -> listens (already read) -> lastListenedByRep -> coachingByRep.lastListenedAt -> CoachingInbox 'Last listened' cell.
write-path: none new (play events already recorded).
