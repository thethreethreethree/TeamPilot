# BUILD - The phone's call screen shows the call brief: highlights, next steps, next meeting

### Phone call brief\nread-path: phone -> GET /api/coach/remote/:id/brief (Bearer) -> briefState() -> card.\nwrite-path: none; the phone never generates a brief.
