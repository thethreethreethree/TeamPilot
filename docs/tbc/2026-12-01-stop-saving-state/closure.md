# CLOSURE - After Stop: 'saving' instead of a false 'didn't capture'; long calls finalize

## What is true now

After Stop the rep sees the call being saved, never a false failure; every call reaches /finalize while the tab is open.

## Residual

```json
[
  {
    "id": "R1-stop-drops-last-words",
    "item": "The sentence in progress at Stop is dropped (no commit before the sockets close).",
    "why_skipped": "Socket protocol change; separate fix.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-01T00:20:00Z",
    "outcome": "In OPEN.md."
  },
  {
    "id": "R2-keepalive-untested",
    "item": "The keepalive size switch has no unit test.",
    "why_skipped": "Stop path not unit-tested.",
    "confidence_it_does_not_matter": "medium",
    "opened_at": "2026-12-01T00:20:00Z",
    "outcome": "In OPEN.md."
  }
]
```

## Not opened

No image, icon, logo, favicon or graphic asset was touched.
