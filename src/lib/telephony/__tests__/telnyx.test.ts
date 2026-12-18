import { describe, it, expect } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { decodeClientState, encodeClientState, parseRecordingSaved, telnyxConfig, verifyTelnyxWebhook, WEBHOOK_TOLERANCE_S } from "../telnyx";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
// The raw 32 key bytes are the last 32 of the SPKI form.
const PUB = Buffer.from(publicKey.export({ format: "der", type: "spki" })).subarray(-32).toString("base64");
const NOW = 1_800_000_000;
const signed = (body: string, ts: number) => sign(null, Buffer.from(`${ts}|${body}`), privateKey).toString("base64");
const SESSION = "6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

describe("verifyTelnyxWebhook", () => {
  const body = '{"data":{"event_type":"call.recording.saved"}}';
  it("accepts a body signed over timestamp|payload with the portal key", () => {
    expect(verifyTelnyxWebhook({ rawBody: body, signature: signed(body, NOW), timestamp: String(NOW), publicKey: PUB, nowS: NOW })).toEqual({ ok: true });
  });
  it("refuses a changed body, a changed timestamp, and another key", () => {
    const sig = signed(body, NOW);
    expect(verifyTelnyxWebhook({ rawBody: body + " ", signature: sig, timestamp: String(NOW), publicKey: PUB, nowS: NOW })).toEqual({ ok: false, reason: "bad-signature" });
    expect(verifyTelnyxWebhook({ rawBody: body, signature: sig, timestamp: String(NOW + 1), publicKey: PUB, nowS: NOW })).toEqual({ ok: false, reason: "bad-signature" });
    const other = Buffer.from(generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" })).subarray(-32).toString("base64");
    expect(verifyTelnyxWebhook({ rawBody: body, signature: sig, timestamp: String(NOW), publicKey: other, nowS: NOW })).toEqual({ ok: false, reason: "bad-signature" });
  });
  it("refuses a replay older than the window, missing headers, and a key that isn't 32 bytes", () => {
    const old = NOW - WEBHOOK_TOLERANCE_S - 1;
    expect(verifyTelnyxWebhook({ rawBody: body, signature: signed(body, old), timestamp: String(old), publicKey: PUB, nowS: NOW })).toEqual({ ok: false, reason: "stale" });
    expect(verifyTelnyxWebhook({ rawBody: body, signature: null, timestamp: String(NOW), publicKey: PUB, nowS: NOW })).toEqual({ ok: false, reason: "missing-headers" });
    expect(verifyTelnyxWebhook({ rawBody: body, signature: signed(body, NOW), timestamp: "soon", publicKey: PUB, nowS: NOW })).toEqual({ ok: false, reason: "missing-headers" });
    expect(verifyTelnyxWebhook({ rawBody: body, signature: signed(body, NOW), timestamp: String(NOW), publicKey: "c2hvcnQ=", nowS: NOW })).toEqual({ ok: false, reason: "bad-key" });
  });
});

describe("client_state", () => {
  it("carries our call id there and back", () => {
    expect(decodeClientState(encodeClientState(SESSION))).toBe(SESSION);
  });
  it("is null for anything that isn't ours", () => {
    expect(decodeClientState(undefined)).toBeNull();
    expect(decodeClientState("not base64 json")).toBeNull();
    expect(decodeClientState(Buffer.from(JSON.stringify({ s: "../etc" })).toString("base64"))).toBeNull();
  });
});

describe("parseRecordingSaved", () => {
  const event = (payload: Record<string, unknown>, type = "call.recording.saved") => ({ data: { event_type: type, payload } });
  const payload = {
    client_state: encodeClientState(SESSION),
    call_session_id: "cs-1",
    channels: "dual",
    recording_started_at: "2026-12-18T10:00:00Z",
    recording_ended_at: "2026-12-18T10:12:30Z",
    recording_urls: { mp3: "https://s3.amazonaws.com/telnyx/rec.mp3", wav: "https://s3.amazonaws.com/telnyx/rec.wav" },
  };
  it("keeps our call, the mp3 link and the length from the two timestamps", () => {
    expect(parseRecordingSaved(event(payload))).toEqual({
      sessionId: SESSION,
      mp3Url: "https://s3.amazonaws.com/telnyx/rec.mp3",
      callSessionId: "cs-1",
      channels: "dual",
      startedAt: "2026-12-18T10:00:00Z",
      endedAt: "2026-12-18T10:12:30Z",
      durationS: 750,
    });
  });
  it("rounds the length to whole seconds (an integer column) and leaves a span over 4 hours unknown", () => {
    expect(parseRecordingSaved(event({ ...payload, recording_ended_at: "2026-12-18T10:00:10.600Z" }))?.durationS).toBe(11);
    expect(parseRecordingSaved(event({ ...payload, recording_ended_at: "2026-12-18T15:00:00Z" }))?.durationS).toBeNull();
  });
  it("ignores other events, calls that aren't ours, and links that aren't https", () => {
    expect(parseRecordingSaved(event(payload, "call.hangup"))).toBeNull();
    expect(parseRecordingSaved(event({ ...payload, client_state: undefined }))).toBeNull();
    expect(parseRecordingSaved(event({ ...payload, recording_urls: { mp3: "http://plain/rec.mp3" } }))).toBeNull();
    expect(parseRecordingSaved(null)).toBeNull();
  });
});

describe("telnyxConfig", () => {
  it("names every setting not yet made", () => {
    expect(telnyxConfig({ TELNYX_API_KEY: "k" })).toEqual({ ok: false, missing: ["TELNYX_CONNECTION_ID", "TELNYX_PUBLIC_KEY", "TELNYX_FROM_NUMBER"] });
    expect(telnyxConfig({ TELNYX_API_KEY: "k", TELNYX_CONNECTION_ID: "c", TELNYX_PUBLIC_KEY: "p", TELNYX_FROM_NUMBER: "+1" }).ok).toBe(true);
  });
});
