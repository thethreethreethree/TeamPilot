# BUILD - Recordings stay online and on the phone; a sent door pitch is no longer re-uploaded forever

### Recordings kept on both sides\nwrite-path: upload confirm -> update(uploaded) -> keepSentRecording (move to kept/<user>/) -> remove from queue; pitch: door-log ok -> same three steps.\nread-path: listKept / keptCopyForSession; purge cron: ruleFor -> {kind:'all'} skips every row with no company setting.
