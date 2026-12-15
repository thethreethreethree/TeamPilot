# BUILD - Labeling an uploaded call saves the whole transcript or none of it

### label-transcript-one-atomic-write
read-path: the route reads the current transcript version to gate a relabel
write-path: one replace RPC writes every labeled line or none