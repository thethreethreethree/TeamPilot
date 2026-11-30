# BUILD - Hashtags in call comments

### Tags
write-path: none (comments are written as before; a tag is just words).
read-path: search ?tag= reads candidate comments and revisions by ilike through the caller's client (comment visibility applies), then pitchesWithTag keeps those whose CURRENT words carry the tag (latest revision; removed → none) and maps pitches to calls; RemoteCallComments links each tag to /dashboard/remote-sales/search?tag=.
