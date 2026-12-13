# BUILD - The trim list and the silenced copy are read by one reader; the call panel is fresh for each call

### trim-one-reader
read-path: recording_trims and recording_trim_restores through activeTrimsBySession after a caller-scoped open.
write-path: none changed.
