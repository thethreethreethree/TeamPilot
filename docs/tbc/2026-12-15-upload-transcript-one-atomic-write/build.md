# BUILD - An uploaded recording saves its words in one write, so two uploads never mix

### upload-transcript-one-atomic-write
read-path: readers use the current transcript version view
write-path: one replace RPC writes every unattributed line or none