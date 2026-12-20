import { createHash, createHmac, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";

/**
 * Telnyx, the dialer's carrier (founder picker 2026-12-18, D13; docs/dialer/TELNYX-DIALER-PLAN.md).
 *
 * Everything here is pure and tested without a Telnyx account. The facts it rests on, and the three it cannot check
 * until the first real call, are listed in the plan.
 */

export type TelnyxConfig = {
  apiKey: string;
  /** The Call Control application: places calls and receives their webhooks. */
  callControlAppId: string;
  /** The credential connection the per-call browser logins are made on. */
  credentialConnectionId: string;
  publicKey: string;
  /** The caller ID reps call from, E.164. */
  fromNumber: string;
  /** Companies switched on to dial (comma-separated ids). Calling costs money per minute, so it is opt-in. */
  companyIds: string[];
};

const ENV_NAMES = {
  apiKey: "TELNYX_API_KEY",
  callControlAppId: "TELNYX_CALL_CONTROL_APP_ID",
  credentialConnectionId: "TELNYX_CREDENTIAL_CONNECTION_ID",
  publicKey: "TELNYX_PUBLIC_KEY",
  fromNumber: "TELNYX_FROM_NUMBER",
  companyIds: "TELNYX_COMPANY_IDS",
} as const;

/** The dialer's settings, or the names of the ones not set (said to the founder, never a silent off). */
export function telnyxConfig(env: Record<string, string | undefined> = process.env): { ok: true; config: TelnyxConfig } | { ok: false; missing: string[] } {
  const v = (k: keyof typeof ENV_NAMES) => (env[ENV_NAMES[k]] ?? "").trim();
  const missing = (Object.keys(ENV_NAMES) as Array<keyof typeof ENV_NAMES>).filter((k) => !v(k)).map((k) => ENV_NAMES[k]);
  if (missing.length) return { ok: false, missing };
  return {
    ok: true,
    config: {
      apiKey: v("apiKey"),
      callControlAppId: v("callControlAppId"),
      credentialConnectionId: v("credentialConnectionId"),
      publicKey: v("publicKey"),
      fromNumber: v("fromNumber"),
      companyIds: v("companyIds").split(",").map((x) => x.trim()).filter(Boolean),
    },
  };
}

/** A phone number Telnyx can dial: E.164, a plus and 8 to 15 digits. */
export function isE164(n: unknown): n is string {
  return typeof n === "string" && /^\+[1-9]\d{7,14}$/.test(n);
}

// DER header of an Ed25519 public key in SubjectPublicKeyInfo form; the 32 raw key bytes follow it.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** How far a webhook's timestamp may be from now. Older is a replay; newer is a wrong clock. */
export const WEBHOOK_TOLERANCE_S = 300;

/**
 * Checks a Telnyx webhook. The documented signed text is `timestamp|payload` over the raw body bytes; the portal's
 * public key is read as the 32-byte Ed25519 key in base64 [ASSUMED, checked on the first real call: a wrong guess
 * refuses every webhook, it never lets an unsigned one in].
 */
export function verifyTelnyxWebhook(args: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  publicKey: string;
  nowS?: number;
}): { ok: true } | { ok: false; reason: "missing-headers" | "stale" | "bad-key" | "bad-signature" } {
  const { rawBody, signature, timestamp, publicKey } = args;
  if (!signature || !timestamp || !/^\d{9,11}$/.test(timestamp)) return { ok: false, reason: "missing-headers" };
  const now = args.nowS ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > WEBHOOK_TOLERANCE_S) return { ok: false, reason: "stale" };
  let key;
  try {
    const raw = Buffer.from(publicKey, "base64");
    if (raw.length !== 32) return { ok: false, reason: "bad-key" };
    key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: "der", type: "spki" });
  } catch {
    return { ok: false, reason: "bad-key" };
  }
  let good = false;
  try {
    good = verify(null, Buffer.from(`${timestamp}|${rawBody}`, "utf8"), key, Buffer.from(signature, "base64"));
  } catch {
    good = false;
  }
  return good ? { ok: true } : { ok: false, reason: "bad-signature" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Our call id (and, on the rep's leg, the number to connect them to), carried through Telnyx as base64 `client_state`. */
export function encodeClientState(sessionId: string, to?: string): string {
  return Buffer.from(JSON.stringify(to ? { s: sessionId, t: to } : { s: sessionId }), "utf8").toString("base64");
}

/** Our call id and dial target back out of `client_state`, or null for anything that isn't ours. */
export function decodeDialState(state: unknown): { sessionId: string; to: string | null } | null {
  if (typeof state !== "string" || !state || state.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(state, "base64").toString("utf8")) as { s?: unknown; t?: unknown };
    if (typeof parsed.s !== "string" || !UUID.test(parsed.s)) return null;
    return { sessionId: parsed.s, to: isE164(parsed.t) ? parsed.t : null };
  } catch {
    return null;
  }
}

/** The call id alone out of `client_state`. */
export function decodeClientState(state: unknown): string | null {
  return decodeDialState(state)?.sessionId ?? null;
}

/**
 * The browser's ticket from "start" to "ring": which call, which per-call login, which number, until when. Signed with a
 * key derived from the API key, so a rep can't ring another rep's browser login or swap the number after the check.
 */
export type DialTicket = { sessionId: string; sipUsername: string; to: string; exp: number };
const ticketKey = (apiKey: string) => createHash("sha256").update(`elostate-telnyx-ticket|${apiKey}`).digest();
export function signDialTicket(t: DialTicket, apiKey: string): string {
  const body = Buffer.from(JSON.stringify(t), "utf8").toString("base64url");
  return `${body}.${createHmac("sha256", ticketKey(apiKey)).update(body).digest("base64url")}`;
}
export function readDialTicket(ticket: unknown, apiKey: string, nowS = Math.floor(Date.now() / 1000)): DialTicket | null {
  if (typeof ticket !== "string" || ticket.length > 2048) return null;
  const [body, mac] = ticket.split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", ticketKey(apiKey)).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as DialTicket;
    if (!UUID.test(t.sessionId) || !/^[A-Za-z0-9_.-]{3,80}$/.test(t.sipUsername) || !isE164(t.to) || !(t.exp > nowS)) return null;
    return t;
  } catch {
    return null;
  }
}

/** audio_duration_seconds is an integer column. */
const wholeSeconds = (s: number | null) => (s === null ? null : Math.round(s));

export type RecordingSaved = {
  sessionId: string;
  mp3Url: string;
  callSessionId: string | null;
  channels: string | null;
  startedAt: string | null;
  endedAt: string | null;
  /** Seconds, from the two timestamps (the event carries no duration). Null when either is missing. */
  durationS: number | null;
};

/**
 * A `call.recording.saved` event (api-reference/callbacks/call-recording-saved), reduced to what the dialer keeps.
 * Null for any other event, for a recording that isn't one of our calls, or for a link that isn't Telnyx's https URL.
 */
export function parseRecordingSaved(body: unknown): RecordingSaved | null {
  const data = (body as { data?: { event_type?: unknown; payload?: Record<string, unknown> } } | null)?.data;
  if (!data || data.event_type !== "call.recording.saved" || !data.payload) return null;
  const p = data.payload;
  const sessionId = decodeClientState(p.client_state);
  const urls = (p.recording_urls ?? {}) as Record<string, unknown>;
  const mp3Url = typeof urls.mp3 === "string" ? urls.mp3 : "";
  if (!sessionId || !/^https:\/\//.test(mp3Url)) return null;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const startedAt = str(p.recording_started_at);
  const endedAt = str(p.recording_ended_at);
  return {
    sessionId,
    mp3Url,
    callSessionId: str(p.call_session_id),
    channels: str(p.channels),
    startedAt,
    endedAt,
    // The recording's own start and end, through the one length rule (a span over 4 h reads as unknown).
    durationS: wholeSeconds(conversationDurationSeconds(null, startedAt, endedAt)),
  };
}

/** A `call.answered` event reduced to what the dialer acts on. */
export function parseCallAnswered(body: unknown): { callControlId: string; sessionId: string; to: string | null } | null {
  const data = (body as { data?: { event_type?: unknown; payload?: Record<string, unknown> } } | null)?.data;
  if (!data || data.event_type !== "call.answered" || !data.payload) return null;
  const st = decodeDialState(data.payload.client_state);
  const id = data.payload.call_control_id;
  if (!st || typeof id !== "string" || !id) return null;
  return { callControlId: id, sessionId: st.sessionId, to: st.to };
}

type Fetch = typeof fetch;
const API = "https://api.telnyx.com/v2";

/**
 * The Telnyx calls the dialer makes (developers.telnyx.com: telephony-credentials, jwt, call-commands/dial,
 * call-commands/transfer-call, call-commands/hangup; credentials list and delete). Each throws with Telnyx's status on failure; the caller says what failed.
 */
export function telnyxApi(apiKey: string, f: Fetch = fetch) {
  const req = async (path: string, body?: unknown, method: "POST" | "GET" | "DELETE" = "POST") => {
    const res = await f(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Telnyx ${path.split("/").slice(0, 3).join("/")} ${res.status}`);
    return res;
  };
  const deleteCredential = async (credentialId: string): Promise<void> => {
    try {
      await req(`/telephony_credentials/${encodeURIComponent(credentialId)}`, undefined, "DELETE");
    } catch (e) {
      if (e instanceof Error && / 404$/.test(e.message)) return;
      throw e;
    }
  };
  return {
    /** One login for one call, expiring with it. */
    async createCredential(connectionId: string, sessionId: string, expiresAt: string): Promise<{ id: string; sipUsername: string }> {
      const j = (await (await req("/telephony_credentials", { connection_id: connectionId, name: `elostate-call-${sessionId}`, tag: sessionId, expires_at: expiresAt })).json()) as { data?: { id?: unknown; sip_username?: unknown } };
      const id = j.data?.id, sip = j.data?.sip_username;
      if (typeof id !== "string" || typeof sip !== "string") throw new Error("Telnyx credential: no id or sip_username");
      return { id, sipUsername: sip };
    },
    /** The browser's login token: the response body is the token as text. */
    async credentialToken(credentialId: string): Promise<string> {
      const t = (await (await req(`/telephony_credentials/${encodeURIComponent(credentialId)}/token`)).text()).trim();
      if (!t) throw new Error("Telnyx token: empty");
      return t;
    },
    /** Removes one login (telephony-credentials delete). Already gone (404) counts as removed. */
    deleteCredential,
    /**
     * Removes every login made for one call, found by its tag (the call id, set in createCredential). Returns how many
     * were removed. A login also expires on its own two hours after it was made; this clears it once the call is over.
     */
    async deleteCallCredentials(sessionId: string): Promise<number> {
      const q = `filter[tag]=${encodeURIComponent(sessionId)}&page[size]=25`;
      const j = (await (await req(`/telephony_credentials?${q}`, undefined, "GET")).json()) as { data?: Array<{ id?: unknown; tag?: unknown }> };
      // Only logins carrying exactly this call's tag, whatever the filter returned.
      const ids = (j.data ?? []).filter((c) => c.tag === sessionId && typeof c.id === "string").map((c) => c.id as string);
      for (const id of ids) await deleteCredential(id);
      return ids.length;
    },
    /** Rings the rep's browser; recording starts when they answer, rep on channel A. */
    async dialRep(args: { appId: string; sipUsername: string; from: string; clientState: string }): Promise<void> {
      await req("/calls", {
        connection_id: args.appId,
        to: `sip:${args.sipUsername}@sip.telnyx.com`,
        from: args.from,
        client_state: args.clientState,
        timeout_secs: 30,
        record: "record-from-answer",
        record_channels: "dual",
        record_format: "mp3",
      });
    },
    /** Hangs up a leg (the rep's, when the customer couldn't be connected, so the rep isn't left on a silent line). */
    async hangup(callControlId: string): Promise<void> {
      await req(`/calls/${encodeURIComponent(callControlId)}/actions/hangup`, {});
    },
    /** Connects the answered rep leg to the customer. */
    async transfer(callControlId: string, args: { to: string; from: string; clientState: string }): Promise<void> {
      await req(`/calls/${encodeURIComponent(callControlId)}/actions/transfer`, { to: args.to, from: args.from, target_leg_client_state: args.clientState });
    },
  };
}
