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

## More facts, for placing the call (read 2026-12-18)

| Fact | Source |
|---|---|
| `POST /v2/calls` needs `connection_id`, `to`, `from`; takes `client_state`, `timeout_secs`, and `record: "record-from-answer"` with `record_channels` (`dual`) and `record_format` (`mp3`) | api-reference/call-commands/dial |
| A credential's create response carries `sip_username`; a logged-in browser is reached at `sip:<sip_username>@sip.telnyx.com` | webrtc/auth/jwt, WebRTC SDK commonalities |
| `call.answered` carries `call_control_id` and `client_state` | api-reference/callbacks/call-answered |
| `actions/transfer` takes `to`, `from` and `target_leg_client_state` | api-reference/call-commands/transfer-call |

## Not in the docs, so checked on the first real call

1. That the dial's `client_state` comes back on `call.recording.saved` when the recording was started by `record` on the
   dial. If it does not, the recording event is ignored (never stamped on the wrong call) and the fix is to start the
   recording with `record_start` on answer instead, which documents `client_state`.
2. That the public key is the raw 32-byte Ed25519 key in base64. The verifier assumes so and refuses on a mismatch, so a
   wrong assumption fails loud (every webhook gets a 401 and is logged). It never lets an unsigned event in.
3. That a Call Control dial to the browser's SIP address rings it, and that answering in the browser fires `call.answered`.
4. A repeat delivery of `call.answered` would ask Telnyx to connect twice; the second is expected to be refused by Telnyx
   because the leg is already connected. Watch for it on the first calls.
5. The recording starts when the rep's browser answers, before the customer picks up, so it includes the ringing. A call
   the customer never answers still leaves a short recording on the call. Watch what transcription makes of it; if it
   scores a ringback as a call, start the recording on the customer's answer instead.
6. Whether the browser login keeps working past its token's lifetime once signed in (logins are made for 2 hours).

## How a call flows

1. The rep presses Call (`POST /api/telephony/telnyx/call`). EloState makes the phone call record and a Telnyx login for
   this one call (expires in 2 hours), and answers the login token and a signed ticket (10 minutes).
2. The browser logs in, then asks to ring (`POST /api/telephony/telnyx/call/ring`). EloState checks the ticket and that the
   call is still the rep's own active phone call, and Telnyx rings the browser. Recording starts when the rep answers,
   rep on channel A. The call's `client_state` holds our call id and the customer's number.
3. The rep answers; `call.answered` arrives and EloState connects the rep to the customer (transfer). The customer's leg
   carries our call id only.
4. On hang-up, `call.recording.saved` arrives. EloState checks the signature, reads our call id, copies the MP3 into
   storage at once, ends the call record and stamps its audio. The transcript is read from the saved audio by the existing
   recovery path (`recoverSessionTranscript`).

## Founder setup (outside the repo, so the dialer stays off until done)

These are paid or account steps. The code checks for each value and says which one is missing. It never pretends to
dial.

| Step | Where |
|---|---|
| Create the Telnyx account and add funds | portal.telnyx.com |
| Buy at least one phone number (the caller ID reps call from) | Numbers |
| Create a Call Control application with its webhook URL set to `https://elostate.com/api/telephony/telnyx/webhook` (its id is `TELNYX_CALL_CONTROL_APP_ID`) | Voice → Call Control |
| Create a credential connection for the browser logins (its id is `TELNYX_CREDENTIAL_CONNECTION_ID`) | Voice → SIP Connections |
| Create an API key | API Keys |
| Copy the webhook public key | API Keys → Public Key |
| Give the credential connection **no outbound voice profile**. The browser only receives the ring; with outbound on, a rep holding the login could dial any number straight from the browser, outside EloState's checks and with no recording | Voice → SIP Connections → the connection |
| On the Call Control application's outbound voice profile, allow only the countries you sell into and set a daily spend limit. EloState accepts any valid number with its country code and does not limit countries itself | Voice → Outbound Voice Profiles |
| Set `TELNYX_API_KEY`, `TELNYX_CALL_CONTROL_APP_ID`, `TELNYX_CREDENTIAL_CONNECTION_ID`, `TELNYX_PUBLIC_KEY`, `TELNYX_FROM_NUMBER` and `TELNYX_COMPANY_IDS` (the companies allowed to call) in Vercel, then Redeploy | Vercel dashboard |
| Confirm it took: https://elostate.com/api/health shows `"telephony": true` under capabilities (a yes or no only; it never names a value) | Browser |

## Recording notice

D11 stays open. The dialer records calls, and the rules on telling the other person differ by place. No notice wording
is written here. The software must not claim a call was announced unless it was.

## Build order

1. Webhook: signature check, the recording-saved handler, the copy into storage, the call record update. Built
   2026-12-18 (bc8796a), first, because it is the part that loses data if it is wrong.
2. Placing the call: start, ring, and connecting the customer on answer. Built 2026-12-18.
3. The Call button and the in-call screen (web). Built 2026-12-18: `DialPanel` under Calls > Start a call, shown only
   when `GET /api/telephony/telnyx/call` says the dialer is on for the company. It loads `@telnyx/webrtc` 2.29.0 only on
   Call, answers its own ring, opens the call's page when the call ends, and ends a call that never connected (the
   webhook ends the ones that did).
4. First real call with the founder's account: checks items 1–3 above.
5. The phone app, after step 4. It needs Telnyx's React Native voice package, which adds native code and so a new App
   Store build that cannot be tried without a device. Building it before a real web call has proved the flow would put
   untested native code into the phone build waiting to ship.
