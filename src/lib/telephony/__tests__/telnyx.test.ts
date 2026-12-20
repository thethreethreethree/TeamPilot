import { describe, it, expect } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { decodeClientState, decodeDialState, encodeClientState, isE164, parseCallAnswered, parseRecordingSaved, readDialTicket, signDialTicket, telnyxApi, telnyxConfig, verifyTelnyxWebhook, WEBHOOK_TOLERANCE_S } from "../telnyx";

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

const FULL = {
  TELNYX_API_KEY: "k",
  TELNYX_CALL_CONTROL_APP_ID: "app",
  TELNYX_CREDENTIAL_CONNECTION_ID: "cc",
  TELNYX_PUBLIC_KEY: "p",
  TELNYX_FROM_NUMBER: "+15550001111",
  TELNYX_COMPANY_IDS: " co1, co2 ,",
};
describe("telnyxConfig", () => {
  it("names every setting not yet made, the company switch included", () => {
    expect(telnyxConfig({ TELNYX_API_KEY: "k" })).toEqual({
      ok: false,
      missing: ["TELNYX_CALL_CONTROL_APP_ID", "TELNYX_CREDENTIAL_CONNECTION_ID", "TELNYX_PUBLIC_KEY", "TELNYX_FROM_NUMBER", "TELNYX_COMPANY_IDS"],
    });
  });
  it("reads the switched-on companies as a list", () => {
    const c = telnyxConfig(FULL);
    expect(c.ok && c.config.companyIds).toEqual(["co1", "co2"]);
  });
});

describe("numbers, dial state and the ticket", () => {
  it("dials only E.164 numbers", () => {
    expect(isE164("+639171234567")).toBe(true);
    for (const bad of ["09171234567", "+0123456789", "+1 555 000", "sip:x@y", "+1234567"]) expect(isE164(bad)).toBe(false);
  });
  it("carries the number to connect on the rep's leg only", () => {
    expect(decodeDialState(encodeClientState(SESSION, "+15550002222"))).toEqual({ sessionId: SESSION, to: "+15550002222" });
    expect(decodeDialState(encodeClientState(SESSION))).toEqual({ sessionId: SESSION, to: null });
  });
  const T = { sessionId: SESSION, sipUsername: "gencredAbc123", to: "+15550002222", exp: NOW + 600 };
  it("a signed ticket reads back until it expires", () => {
    const t = signDialTicket(T, "key");
    expect(readDialTicket(t, "key", NOW)).toEqual(T);
    expect(readDialTicket(t, "key", NOW + 601)).toBeNull();
  });
  it("a ticket with another key, or with the number or login swapped, is refused", () => {
    const t = signDialTicket(T, "key");
    expect(readDialTicket(t, "other", NOW)).toBeNull();
    const [, mac] = t.split(".");
    const swapped = Buffer.from(JSON.stringify({ ...T, to: "+15559999999" })).toString("base64url");
    expect(readDialTicket(`${swapped}.${mac}`, "key", NOW)).toBeNull();
    expect(readDialTicket("garbage", "key", NOW)).toBeNull();
  });
});

describe("parseCallAnswered", () => {
  it("keeps the leg id, our call and the number to connect", () => {
    expect(parseCallAnswered({ data: { event_type: "call.answered", payload: { call_control_id: "v3:abc", client_state: encodeClientState(SESSION, "+15550002222") } } })).toEqual({ callControlId: "v3:abc", sessionId: SESSION, to: "+15550002222" });
    expect(parseCallAnswered({ data: { event_type: "call.answered", payload: { call_control_id: "v3:abc", client_state: "x" } } })).toBeNull();
    expect(parseCallAnswered({ data: { event_type: "call.hangup", payload: {} } })).toBeNull();
  });
});

describe("telnyxApi", () => {
  const calls: Array<{ url: string; body: unknown; auth: string | null }> = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init.headers).get("authorization") });
    if (url.includes("fail")) return new Response("no", { status: 422 });
    if (url.endsWith("/token")) return new Response("jwt.token.here\n");
    if (url.endsWith("/telephony_credentials")) return Response.json({ data: { id: "cred1", sip_username: "gencredAbc" } });
    return Response.json({ data: {} });
  }) as unknown as typeof fetch;
  it("sends the documented paths and fields with the key", async () => {
    const api = telnyxApi("KEY", f);
    expect(await api.createCredential("cc", SESSION, "2026-12-18T12:00:00Z")).toEqual({ id: "cred1", sipUsername: "gencredAbc" });
    expect(await api.credentialToken("cred1")).toBe("jwt.token.here");
    await api.dialRep({ appId: "app", sipUsername: "gencredAbc", from: "+15550001111", clientState: "cs" });
    await api.transfer("v3:abc", { to: "+15550002222", from: "+15550001111", clientState: "cs2" });
    expect(calls.map((c) => c.url)).toEqual([
      "https://api.telnyx.com/v2/telephony_credentials",
      "https://api.telnyx.com/v2/telephony_credentials/cred1/token",
      "https://api.telnyx.com/v2/calls",
      "https://api.telnyx.com/v2/calls/v3%3Aabc/actions/transfer",
    ]);
    expect(calls.every((c) => c.auth === "Bearer KEY")).toBe(true);
    expect(calls[0]!.body).toEqual({ connection_id: "cc", name: `elostate-call-${SESSION}`, tag: SESSION, expires_at: "2026-12-18T12:00:00Z" });
    expect(calls[2]!.body).toMatchObject({ connection_id: "app", to: "sip:gencredAbc@sip.telnyx.com", record: "record-from-answer", record_channels: "dual", client_state: "cs" });
    expect(calls[3]!.body).toEqual({ to: "+15550002222", from: "+15550001111", target_leg_client_state: "cs2" });
  });
  it("throws with Telnyx's status, never a silent success", async () => {
    await expect(telnyxApi("KEY", f).credentialToken("fail")).rejects.toThrow(/422/);
  });
  it("removes only the logins tagged with this call, and an already-gone login counts as removed", async () => {
    const seen: Array<{ url: string; method: string }> = [];
    const g = (async (url: string, init: RequestInit) => {
      seen.push({ url, method: String(init.method) });
      if (init.method === "GET") {
        return Response.json({ data: [{ id: "c1", tag: SESSION }, { id: "c2", tag: "another-call" }, { id: "c3", tag: SESSION }] });
      }
      if (url.endsWith("/c3")) return new Response("gone", { status: 404 });
      return Response.json({ data: {} });
    }) as unknown as typeof fetch;
    expect(await telnyxApi("KEY", g).deleteCallCredentials(SESSION)).toBe(2);
    expect(seen).toEqual([
      { url: `https://api.telnyx.com/v2/telephony_credentials?filter[tag]=${SESSION}&page[size]=25`, method: "GET" },
      { url: "https://api.telnyx.com/v2/telephony_credentials/c1", method: "DELETE" },
      { url: "https://api.telnyx.com/v2/telephony_credentials/c3", method: "DELETE" },
    ]);
  });
  it("a refused delete other than 404 still throws", async () => {
    const g = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
    await expect(telnyxApi("KEY", g).deleteCredential("c1")).rejects.toThrow(/500/);
  });
});
