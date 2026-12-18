import { createPublicKey, verify } from "node:crypto";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";

/**
 * Telnyx, the dialer's carrier (founder picker 2026-12-18, D13; docs/dialer/TELNYX-DIALER-PLAN.md).
 *
 * Everything here is pure and tested without a Telnyx account. The facts it rests on, and the three it cannot check
 * until the first real call, are listed in the plan.
 */

export type TelnyxConfig = { apiKey: string; connectionId: string; publicKey: string; fromNumber: string };

const ENV_NAMES = {
  apiKey: "TELNYX_API_KEY",
  connectionId: "TELNYX_CONNECTION_ID",
  publicKey: "TELNYX_PUBLIC_KEY",
  fromNumber: "TELNYX_FROM_NUMBER",
} as const;

/** The dialer's settings, or the names of the ones not set (said to the founder, never a silent off). */
export function telnyxConfig(env: Record<string, string | undefined> = process.env): { ok: true; config: TelnyxConfig } | { ok: false; missing: string[] } {
  const entries = Object.entries(ENV_NAMES).map(([k, name]) => [k, (env[name] ?? "").trim()] as const);
  const missing = entries.filter(([, v]) => !v).map(([k]) => ENV_NAMES[k as keyof typeof ENV_NAMES]);
  if (missing.length) return { ok: false, missing };
  return { ok: true, config: Object.fromEntries(entries) as TelnyxConfig };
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

/** Our call id, carried through Telnyx as `client_state` (base64, as Telnyx requires). */
export function encodeClientState(sessionId: string): string {
  return Buffer.from(JSON.stringify({ s: sessionId }), "utf8").toString("base64");
}

/** The call id back out of `client_state`, or null for anything that isn't ours. */
export function decodeClientState(state: unknown): string | null {
  if (typeof state !== "string" || !state || state.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(state, "base64").toString("utf8")) as { s?: unknown };
    return typeof parsed.s === "string" && UUID.test(parsed.s) ? parsed.s : null;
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
