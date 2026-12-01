# Zoom test with a rep — checklist (2026-12-01)

From the pre-Zoom audit (docs/audits/2026-12-01-pre-zoom-audit.md). What makes the first test capture both sides,
what to look at, and what is known not to work yet.

## Before the call (the rep)
1. **Join Zoom in the browser** — desktop Chrome or Edge, "Join from your browser". A call in the Zoom desktop app has
   no tab to share, so only the rep's side would be recorded.
2. **Wear headphones.** Through laptop speakers the rep's mic also hears the prospect, and their words get saved twice
   (once as the rep's).
3. In EloState: Remote Sales → **Today** → Start a call → **Online video** → name the client → **Start Coaching**.
4. When the browser asks what to share: pick **the Zoom tab** and tick **"Share tab audio"**. The panel should then
   say "Recording and transcribing both sides". Any other message says what went wrong.

## During the call
- Both sides' words should appear live: the rep's from the mic, the prospect's from the tab.

## Ending
- **Pause a beat before pressing Stop.**
- On Stop the naming step opens at once; the review is written on the server and arrives on the call page within
  about a minute ("Saving your call and writing its review" until then).

## The manager's side (best on a second screen, during the call)
- Open the rep's call from **Recordings** while it's live: it shows as in progress, with the live transcript.
- When the rep presses Stop, the page moves on by itself — processing, then scored — no refresh needed.
- The Coaching tab speaks to the manager, not as the rep, and offers no "Prepare my coaching" (that's the rep's).

## What to look at afterwards
- The call under **Recordings** (rep and manager).
- The transcript: both sides, right speakers, nothing doubled.
- The score and review on the call page.
- **Objections** (Trackers / Training): the call should count as read within a few minutes.

## Known limits (not bugs to report)
- The Zoom desktop app can't be captured live — browser only, or upload the recording afterwards.
- On a Mac, a desktop app's system audio can't be shared at all.
- Echo through speakers isn't detected — headphones avoid it.
- Layouts haven't been checked by eye in a signed-in browser before; this test is the first look.

Not opened: none of the founder's private reference folders or PDFs.
