# BUILD - Saving a call a library folder already holds reuses its item instead of adding a second

### Library reuse\nread-path: route (service role, company-pinned) -> library_items (folder, call, no clip) + library_item_removals -> reusableItem().\nwrite-path: library_items insert only when no live item is reused; no other write changes.
