# BUILD - Pipeline Ask sees logged replies and meetings

### Pipeline Ask replies
write-path: none.
read-path: listProspects (lastReplyAt) -> order by lastContactAt -> buildPipelineContext adds the reply line -> askCoachTurn.
