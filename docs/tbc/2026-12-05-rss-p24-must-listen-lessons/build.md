# BUILD - Phase 24: must-listen lessons — no skipping, no speed-up, server-timed (F17.2); erasure no longer blocked by a lesson's library link

### Must-listen start
write-path: rep taps Start listening -> POST /api/coach/remote/course-assignments/listen -> own assignment + current must-listen step + openListenItem (removals, company folder, hiddenFrom, canPlay) -> insert training_lesson_listens (need_ms).
read-path: PUT /api/coach/remote/course-assignments -> training_lesson_listens for this rep/assignment/step -> listenedThrough -> completion or 409.
### Must-listen authoring
write-path: CourseManager checkbox -> PUT/POST /api/coach/remote/courses -> parseSteps(mustWatch) -> itemListenNeed (length known) -> training_course_steps.must_watch.
read-path: GET /api/coach/remote/course-assignments -> currentSteps(mustWatch) -> AssignedCourses MustListen.
### Erasure unlink
write-path: erasure route -> rss_erase_sessions -> update training_course_steps set library_item_id=null, must_watch=false (rule yields to rss.erasure) -> delete library_items.
read-path: verify:live 'erasure can't be blocked by a reference' -> pg_constraint vs the erasure functions' delete/update targets.
