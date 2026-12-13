# BUILD - Teammates comment on a call in the Library, under the same rule as playing it, and erasure deletes the comments with the call

### library-comments
read-path: library_item_comments and profiles through the service role, pinned to the company, behind libraryItemAccess.
write-path: library_item_comments insert through the service role as the caller, plus an audit row.
