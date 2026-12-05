# CHECK - Phase 24: must-listen lessons — no skipping, no speed-up, server-timed (F17.2); erasure no longer blocked by a lesson's library link

## Commands

```
lessonListen (8), lessonListenServer (6), listen route (3), course-assignments must-listen (2), courses route must-listen (1), courses parse/current (2), AssignedCourses must-listen render (3); live rolled-back probes of 0428 (shape check, no-op update, 23503 before / clean delete after); verify:live 36/36 and the new check shown failing on 0427's body; npm run check.
npm run check → gates the commit
```

## Findings

Erasure was blockable: a lesson's library_item_id (0359, no delete action) would make rss_erase_sessions fail with 23503 for any call a course lesson pointed at — a §3.1.1 legal obligation silently unfulfillable. Swept the class live: no other no-action reference into an erased table from a table erasure doesn't handle.

No findings left open at build time.
