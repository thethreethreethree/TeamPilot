# Dial from EloState (Telnyx)

Decision D13, closed 2026-12-18. The founder picked Telnyx (about $0.66 an hour of calling against about $1.23 for
Twilio). Until then the dialer was listed as "deliberately not built".

## What it does

A rep presses Call on a prospect or contact in Remote Sales. The phone rings through the rep's browser or the phone
app. The call is recorded on two channels (rep on one, customer on the other) and lands in Remote Sales → Calls as a
phone call, like an uploaded recording. Transcription, scoring, Find a moment, Ask and every coaching surface then
work as they do now. The rep does not upload anything and does not tap "which voice is you".

## Facts from Telnyx's docs (read 2026-12-18)

| Fact | Source |
|---|---|
| A browser logs in with a token from `POST /v2/telephony_credentials/{id}/token`. The response is the token as plain text, valid 24 hours | developers.telnyx.com/docs/voice/webrtc/auth/jwt |
| A credential is created with `POST /v2/telephony_credentials` and needs `connection_id` | developers.telnyx.com/docs/voice/webrtc/auth/telephony-credentials |
| A browser calls with `new TelnyxRTC({ login_token })`, then `newCall({ destinationNumber, callerNumber, remoteElement })` | js-sdk tutorials, ICallOptions |
| `record_start` takes `channels: "dual"` (first leg on channel A) and `client_state` | api-reference/call-commands/recording-start |
| Outbound voice profiles can record every call: `call_recording.call_recording_type` (`all`), `call_recording_channels` (`dual`) | api-reference/outbound-voice-profiles |
| The finished recording arrives as `call.recording.saved`. `data.payload` has `call_session_id`, `call_leg_id`, `client_state`, `channels`, `recording_started_at`, `recording_ended_at`, `recording_urls.mp3` / `.wav` | api-reference/callbacks/call-recording-saved |
| `recording_urls` expire after 10 minutes, so the webhook copies the file at once | same page |
| Webhooks carry `telnyx-signature-ed25519` and `telnyx-timestamp`. The documented signed text is `timestamp|payload`. The public key is in the portal | same page, receiving-webhooks |
| Webhooks for a connection go to its `webhook_event_url` | api-reference/credential-connections |

## Not in the docs, so checked on the first real call

1. Whether a browser-placed call can carry our call id back on its webhooks. ICallOptions lists no `clientState`. So
   the build does not rely on it: the server starts the recording itself (`record_start` with `client_state` = our call
   id), which is documented.
2. That the public key is the raw 32-byte Ed25519 key in base64. The verifier assumes so and refuses on a mismatch, so a
   wrong assumption fails loud (every webhook gets a 401 and is logged). It never lets an unsigned event in.
3. That calls from a browser credential reach the connection's `webhook_event_url`.

## How a call flows

1. The rep presses Call. EloState creates the phone call record (status active, context `phone`) and asks Telnyx to
   place the call, with our call id as `client_state`.
2. When the customer answers, EloState starts a two-channel recording, passing the same `client_state`.
3. On hang-up, `call.recording.saved` arrives. EloState checks the signature, reads our call id from `client_state`,
   copies the MP3 into storage, ends the call record and stamps its audio.
4. The transcript is read from the saved audio by the existing recovery path (`recoverSessionTranscript`). The rep is
   channel A, so the two sides are known without asking.

## Founder setup (outside the repo, so the dialer stays off until done)

These are paid or account steps. The code checks for each value and says which one is missing. It never pretends to
dial.

| Step | Where |
|---|---|
| Create the Telnyx account and add funds | portal.telnyx.com |
| Buy at least one phone number (the caller ID reps call from) | Numbers |
| Create a Call Control application with its webhook URL set to `https://elostate.com/api/telephony/telnyx/webhook` | Voice → Call Control |
| Create an API key | API Keys |
| Copy the webhook public key | API Keys → Public Key |
| Set `TELNYX_API_KEY`, `TELNYX_CONNECTION_ID`, `TELNYX_PUBLIC_KEY`, `TELNYX_FROM_NUMBER` in Vercel, then Redeploy | Vercel dashboard |

## Recording notice

D11 stays open. The dialer records calls, and the rules on telling the other person differ by place. No notice wording
is written here. The software must not claim a call was announced unless it was.

## Build order

1. Webhook: signature check, the recording-saved handler, the copy into storage, the call record update. Built and
   tested first, because it is the part that loses data if it is wrong.
2. Placing the call from the server, and starting the recording on answer.
3. The Call button and the in-call screen (web), then the phone app.
4. First real call with the founder's account: checks items 1–3 above.
