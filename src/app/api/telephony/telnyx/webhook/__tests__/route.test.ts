import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";

/**
 * Dial from EloState (D13, founder picker 2026-12-18): a signed `call.recording.saved` for one of our phone calls is
 * copied into storage at once and stamped on the call, the call ends, and its transcript is read from the audio.
 * Unsigned, foreign or repeated events change nothing.
 */
const st = vi.hoisted(() => ({
  session: null as Record<string, unknown> | null,
  readError: null as { message: string } | null,
  updates: [] as Array<{ patch: Record<string, unknown>; filters: Array<[string, string, unknown]> }>,
  stampedRows: 1,
  refused: false,
  removedFiles: [] as string[][],
  uploads: [] as Array<{ storagePath: string; contentType: string; size: number }>,
  statuses: [] as unknown[],
  recovered: [] as unknown[],
  after: [] as Array<() => unknown>,
  transfers: [] as Array<{ id: string; a: unknown }>,
  transferFail: false,
  hangups: [] as string[],
  claims: new Set<string>(),
  cleaned: [] as string[],
  cleanFail: false,
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => st.after.push(fn) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/telephony/telnyx", async (orig) => {
  const real = await orig<typeof import("@/lib/telephony/telnyx")>();
  return {
    ...real,
    telnyxApi: () => ({
      transfer: async (id: string, a: unknown) => {
        if (st.transferFail) throw new Error("Telnyx /calls 422");
        st.transfers.push({ id, a });
      },
      hangup: async (id: string) => {
        st.hangups.push(id);
      },
      deleteCallCredentials: async (id: string) => {
        if (st.cleanFail) throw new Error("Telnyx /telephony_credentials 500");
        st.cleaned.push(id);
        return 1;
      },
    }),
  };
});
vi.mock("@/lib/data/salesCoach", () => ({ setSessionStatus: vi.fn(async (a: unknown) => (st.statuses.push(a), {})) }));
vi.mock("@/lib/coach/v5/transcriptRecovery", () => ({ recoverSessionTranscript: vi.fn(async (a: unknown) => (st.recovered.push(a), { status: "recovered" })) }));
vi.mock("@/lib/storage/assets", () => ({
  ASSETS_BUCKET: "assets",
  recordingMaxBytes: () => 100,
  buildStoragePath: ({ companyId }: { companyId: string }) => `${companyId}/2026/12/file.mp3`,
  uploadAssetBytes: vi.fn(async (a: { storagePath: string; contentType: string; bytes: ArrayBuffer }) => (st.uploads.push({ storagePath: a.storagePath, contentType: a.contentType, size: a.bytes.byteLength }), { ok: true })),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ remove: async (paths: string[]) => (st.removedFiles.push(paths), { error: null }) }) },
    from: (table: string) => {
      if (table === "dial_step_claims")
        return {
          insert: async (row: { session_id: string; step: string; company_id: string }) => {
            const k = `${row.session_id}:${row.step}:${row.company_id}`;
            if (st.claims.has(k)) return { error: { code: "23505", message: "duplicate" } };
            st.claims.add(k);
            return { error: null };
          },
        };
      const filters: Array<[string, string, unknown]> = [];
      let patch: Record<string, unknown> | null = null;
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (k: string, v: unknown) => (filters.push(["eq", k, v]), b);
      b.is = (k: string, v: unknown) => (filters.push(["is", k, v]), b);
      b.update = (p: Record<string, unknown>) => ((patch = p), b);
      b.maybeSingle = async () => ({ data: st.session, error: st.readError });
      b.then = (res: (v: unknown) => unknown) => {
        if (patch) st.updates.push({ patch, filters });
        if (patch && st.refused) return res({ data: null, error: { message: "RSS: audio removed — this call's recording was deleted" } });
        return res({ data: Array.from({ length: st.stampedRows }, () => ({ id: "x" })), error: null });
      };
      return b;
    },
  }),
}));
import { POST } from "../route";
import { decodeDialState, encodeClientState } from "@/lib/telephony/telnyx";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PUB = Buffer.from(publicKey.export({ format: "der", type: "spki" })).subarray(-32).toString("base64");
const CALL = "6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const event = (over: Record<string, unknown> = {}, type = "call.recording.saved") =>
  JSON.stringify({
    data: {
      event_type: type,
      payload: {
        client_state: encodeClientState(CALL),
        recording_started_at: "2026-12-18T10:00:00Z",
        recording_ended_at: "2026-12-18T10:01:40Z",
        recording_urls: { mp3: "https://telnyx.example/rec.mp3" },
        ...over,
      },
    },
  });
const post = (body: string, opts: { sign?: boolean; ts?: number } = {}) => {
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = { "telnyx-timestamp": String(ts) };
  if (opts.sign !== false) headers["telnyx-signature-ed25519"] = sign(null, Buffer.from(`${ts}|${body}`), privateKey).toString("base64");
  return POST(new Request("http://t/api/telephony/telnyx/webhook", { method: "POST", headers, body }) as never);
};
const fetchMock = vi.fn();

beforeEach(() => {
  process.env.TELNYX_PUBLIC_KEY = PUB;
  st.session = { id: CALL, company_id: "co1", agent_id: "rep1", context: "phone", status: "active", audio_asset_url: null };
  st.readError = null;
  st.updates = [];
  st.stampedRows = 1;
  st.refused = false;
  st.removedFiles = [];
  st.uploads = [];
  st.statuses = [];
  st.recovered = [];
  st.after = [];
  st.transfers = [];
  st.transferFail = false;
  st.hangups = [];
  st.claims = new Set();
  st.cleaned = [];
  st.cleanFail = false;
  Object.assign(process.env, { TELNYX_API_KEY: "KEY", TELNYX_CALL_CONTROL_APP_ID: "app", TELNYX_CREDENTIAL_CONNECTION_ID: "cc", TELNYX_FROM_NUMBER: "+15550001111", TELNYX_COMPANY_IDS: "co1" });
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(new Uint8Array(40), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("Telnyx webhook", () => {
  it("saves the recording onto our phone call, ends it and reads its words from the audio", async () => {
    const r = await post(event());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, saved: true });
    expect(fetchMock).toHaveBeenCalledWith("https://telnyx.example/rec.mp3", expect.anything());
    expect(st.uploads).toEqual([{ storagePath: "co1/2026/12/file.mp3", contentType: "audio/mpeg", size: 40 }]);
    expect(st.updates[0]!.patch).toEqual({ audio_asset_url: "assets/co1/2026/12/file.mp3", audio_duration_seconds: 100, audio_started_at: "2026-12-18T10:00:00Z", ended_at: "2026-12-18T10:01:40Z" });
    expect(st.updates[0]!.filters).toContainEqual(["is", "audio_asset_url", null]);
    expect(st.statuses).toEqual([{ sessionId: CALL, status: "ended", actorId: "rep1" }]);
    // Two jobs after the reply: the login removal (before any exit that could skip it) and the transcript.
    expect(st.after).toHaveLength(2);
    for (const fn of st.after.splice(0)) await fn();
    expect(st.recovered).toEqual([expect.objectContaining({ sessionId: CALL, companyId: "co1", actorId: "rep1" })]);
    // The call is over, so its browser login is removed.
    expect(st.cleaned).toEqual([CALL]);
  });
  it("a call whose recording was deleted or erased: the saved file is removed, Telnyx is told yes, nothing is transcribed (supervisor round 67)", async () => {
    st.refused = true;
    const r = await post(event());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, removed: true });
    expect(st.removedFiles).toEqual([["co1/2026/12/file.mp3"]]);
    expect(st.statuses).toEqual([]);
    for (const fn of st.after.splice(0)) await fn();
    expect(st.recovered).toEqual([]);
  });
  it("a login that can't be removed still lets the call's words be read", async () => {
    st.cleanFail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(event())).status).toBe(200);
    for (const fn of st.after.splice(0)) await fn();
    expect(st.cleaned).toEqual([]);
    expect(st.recovered).toHaveLength(1);
    expect(err).toHaveBeenCalledWith(expect.stringMatching(/removing the login/));
    err.mockRestore();
  });
  it("refuses an unsigned, tampered or stale event and changes nothing", async () => {
    expect((await post(event(), { sign: false })).status).toBe(401);
    const ts = Math.floor(Date.now() / 1000);
    const sig = sign(null, Buffer.from(`${ts}|${event()}`), privateKey).toString("base64");
    const tampered = await POST(new Request("http://t/x", { method: "POST", headers: { "telnyx-timestamp": String(ts), "telnyx-signature-ed25519": sig }, body: event({ recording_urls: { mp3: "https://evil.example/x.mp3" } }) }) as never);
    expect(tampered.status).toBe(401);
    expect((await post(event(), { ts: ts - 3600 })).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(st.updates).toEqual([]);
  });
  it("with no public key set, says the dialer isn't set up rather than dropping events", async () => {
    delete process.env.TELNYX_PUBLIC_KEY;
    const r = await post(event());
    expect(r.status).toBe(503);
    expect(st.updates).toEqual([]);
  });
  it("ignores other events, calls that aren't ours and calls that aren't phone calls", async () => {
    expect(await (await post(event({}, "call.hangup"))).json()).toEqual({ ok: true, ignored: true });
    st.session = null;
    expect(await (await post(event())).json()).toEqual({ ok: true, ignored: true });
    st.session = { id: CALL, company_id: "co1", agent_id: "rep1", context: "video", status: "active", audio_asset_url: null };
    expect(await (await post(event())).json()).toEqual({ ok: true, ignored: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("a repeat delivery finds the audio already saved and changes nothing", async () => {
    st.session = { ...st.session!, audio_asset_url: "assets/co1/old.mp3" };
    expect(await (await post(event())).json()).toEqual({ ok: true, duplicate: true });
    expect(fetchMock).not.toHaveBeenCalled();
    st.session = { ...st.session!, audio_asset_url: null };
    st.stampedRows = 0;
    expect(await (await post(event())).json()).toEqual({ ok: true, duplicate: true });
    expect(st.statuses).toEqual([]);
  });
  it("a failed download or an oversized file is a retryable error, and the call is not stamped", async () => {
    fetchMock.mockResolvedValueOnce(new Response("gone", { status: 403 }));
    expect((await post(event())).status).toBe(502);
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(200), { status: 200 }));
    expect((await post(event())).status).toBe(502);
    expect(st.updates).toEqual([]);
    st.readError = { message: "timeout" };
    expect((await post(event())).status).toBe(500);
  });
  it("a recording Telnyx saved removes the call's login even when our copy fails (supervisor 2026-12-21)", async () => {
    fetchMock.mockResolvedValueOnce(new Response("gone", { status: 403 }));
    expect((await post(event())).status).toBe(502);
    for (const fn of st.after.splice(0)) await fn();
    expect(st.cleaned).toEqual([CALL]);
  });
  it("the rep answers: connects them to the customer, the new leg carrying our call id only", async () => {
    const answered = JSON.stringify({ data: { event_type: "call.answered", payload: { call_control_id: "v3:rep", client_state: encodeClientState(CALL, "+15550002222") } } });
    expect(await (await post(answered)).json()).toEqual({ ok: true, connected: true });
    expect(st.transfers).toHaveLength(1);
    const t = st.transfers[0]!;
    expect(t.id).toBe("v3:rep");
    const a = t.a as { to: string; from: string; clientState: string };
    expect(a).toMatchObject({ to: "+15550002222", from: "+15550001111" });
    expect(decodeDialState(a.clientState)).toEqual({ sessionId: CALL, to: null });
    // The customer's leg answering carries no number, so it connects nothing.
    const customer = JSON.stringify({ data: { event_type: "call.answered", payload: { call_control_id: "v3:cust", client_state: encodeClientState(CALL) } } });
    expect(await (await post(customer)).json()).toEqual({ ok: true, ignored: true });
    expect(st.transfers).toHaveLength(1);
  });
  it("connects once: the same answered event sent again connects no second leg, and the claim is pinned to the call's company", async () => {
    const answered = JSON.stringify({ data: { event_type: "call.answered", payload: { call_control_id: "v3:rep", client_state: encodeClientState(CALL, "+15550002222") } } });
    expect(await (await post(answered)).json()).toEqual({ ok: true, connected: true });
    expect(await (await post(answered)).json()).toEqual({ ok: true, duplicate: true });
    expect(st.transfers).toHaveLength(1);
    expect([...st.claims]).toEqual([`${CALL}:connect:co1`]);
  });
  it("a failed connect hangs up the rep's leg and tells Telnyx to stop resending, rather than a silent line", async () => {
    st.transferFail = true;
    const answered = JSON.stringify({ data: { event_type: "call.answered", payload: { call_control_id: "v3:rep", client_state: encodeClientState(CALL, "+15550002222") } } });
    const r = await post(answered);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, connected: false });
    expect(st.hangups).toEqual(["v3:rep"]);
  });
  it("an answered event for a call that isn't a phone call connects nothing", async () => {
    st.session = { ...st.session!, context: "video" };
    const answered = JSON.stringify({ data: { event_type: "call.answered", payload: { call_control_id: "v3:rep", client_state: encodeClientState(CALL, "+15550002222") } } });
    expect(await (await post(answered)).json()).toEqual({ ok: true, ignored: true });
    expect(st.transfers).toHaveLength(0);
  });
});
