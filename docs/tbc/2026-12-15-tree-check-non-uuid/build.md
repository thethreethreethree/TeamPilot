# BUILD - A rep id that is not an id is answered as not on the team, instead of couldnt check your team

### tree-check-non-uuid
read-path: the reporting tree helpers drop ids that are not uuids before the database call
write-path: scenario rubric and stage tags refuse a malformed scenario id