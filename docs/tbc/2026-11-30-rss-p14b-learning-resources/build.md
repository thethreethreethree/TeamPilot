# BUILD - learning resources on a low score; 14a review fixes

### Learning resources (0416)
write-path: POST /api/coach/remote/element-resources { add | remove } inserts through the caller's client; 0416's policy requires a Sales Coach manager as themselves; the route checks the element against the phone & video rubric, the link (https or /dashboard/), and five per element.
read-path: GET /api/coach/remote/element-resources (company members); LowScoreResources under a phone & video score shows the resources of elements graded missed or partial in the score on screen.

### 14a review fixes
write-path: 0417 — a mark needs a finished phone or video call, in the policy.
read-path: coaching-metrics drops requests about calls of the other type when a call type is chosen; loadCoachingEvents counts each row once by id.
