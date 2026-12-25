import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 27. The setup below is copied from publicApiUpload.test.ts.
 * active person of the KEY's company; a daily cap per key counted before transcription; the app upload's file rules; JSON
 * returns a signed upload for a file named after the call, and finalize accepts only that file, only for a call made
 * through the API, once; multipart works for small files; nothing is scored here (the rep's voice pick scores it).
 */
const REP = "11111111-1111-4111-8111-111111111111";
const CALL = "22222222-2222-4222-8222-222222222222";
const st = vi.hoisted(() => ({
  auth: null as unknown,
  rep: null as unknown,
  uploadsToday: 0,
  apiMade: 1,
  prior: null as unknown,
  // Answers for the audit_log lookups in order, before falling back to `prior` (the second lookup a held key makes).
  priorQueue: [] as unknown[],
  claims: [] as string[],
  claimAnswers: [] as Array<"won" | "taken" | "unavailable" | Error>,
  stale: false,
  released: [] as string[],
  call: null as unknown,
  info: { sizeBytes: 10, contentType: "audio/mpeg" } as unknown,
  eqs: [] as Array<[string, string, unknown]>,
  inserts: [] as Array<{ table: string; row: unknown }>,
  updates: [] as Array<{ table: string; patch: unknown }>,
  // Rows the conditional pointer write returns: empty when another finalize already set it.
  updatedRows: [{ id: "x" }] as unknown[],
  auditOk: true,
  transcribe: { ok: true, segments: [{ speakerId: "speaker_0", text: "hi" }], durationSeconds: 60 } as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/publicApi", () => ({ authenticateApiKey: vi.fn(async () => st.auth), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("../publicApi", () => ({ authenticateApiKey: vi.fn(async () => st.auth), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("@/lib/data/salesCoach", () => ({
  createSession: vi.fn(async (a: Record<string, unknown>) => ({ id: CALL, startedAt: "2026-11-27T10:00:00Z", ...a })),
  setSessionStatus: vi.fn(async () => ({})),
}));
vi.mock("@/lib/storage/assets", () => ({
  buildStoragePath: (a: { companyId: string; fileId: string }) => `${a.companyId}/2026/11/${a.fileId}.mp3`,
  createSignedUploadTarget: vi.fn(async (a: { companyId: string; fileId: string }) => ({ ok: true, storagePath: `${a.companyId}/2026/11/${a.fileId}.mp3`, token: "tok" })),
  getAssetObjectInfo: vi.fn(async () => st.info),
  downloadAssetBytes: vi.fn(async () => ({ ok: true, bytes: Buffer.from("abc"), contentType: "audio/mpeg" })),
  uploadAssetBytes: vi.fn(async () => ({ ok: true })),
  recordingMaxBytes: () => 1000,
  ASSETS_BUCKET: "assets-v1",
  EXECUTABLE_EXTENSIONS: [".exe"],
}));
vi.mock("@/lib/coach/v5/transcribeUpload", () => ({ transcribeUploadedAudio: vi.fn(async () => st.transcribe) }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: vi.fn(async (_a: unknown, c: { scope: string; key: string; companyId: string }) => {
    st.claims.push(`${c.scope}|${c.key}|${c.companyId}`);
    const next = st.claimAnswers.shift() ?? "won";
    if (next instanceof Error) throw next;
    return next;
  }),
  releaseOnce: vi.fn(async (_a: unknown, c: { key: string }) => void st.released.push(c.key)),
  releaseStaleOnce: vi.fn(async () => st.stale),
}));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => st.auditOk) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.gte = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      q.limit = () => q;
      q.maybeSingle = async () => ({ data: table === "profiles" ? st.rep : table === "coaching_sessions" ? st.call : table === "audit_log" ? (st.priorQueue.length ? st.priorQueue.shift() : st.prior) : null, error: null });
      q.update = (patch: unknown) => (st.updates.push({ table, patch }), (q.__upd = true), q);
      q.is = () => q;
      // counts: audit_log is read for the daily cap (by key) and for "made through the API" (by object id)
      q.then = (r: (v: unknown) => unknown) => r({ error: null, data: q.__upd ? st.updatedRows : undefined, count: table === "audit_log" ? (st.eqs.some(([t, c]) => t === "audit_log" && c === "object_id") ? st.apiMade : st.uploadsToday) : 0 });
      q.insert = async (row: unknown) => (st.inserts.push({ table, row }), { error: null });
      return q;
    },
  }),
}));
import { POST as CREATE } from "@/app/api/v1/calls/route";
import { createSession } from "@/lib/data/salesCoach";

const json = (b: unknown, idem?: string) => new Request("http://x/api/v1/calls", { method: "POST", headers: { "content-type": "application/json", ...(idem ? { "idempotency-key": idem } : {}) }, body: JSON.stringify(b) });
const META = { repId: REP, channel: "phone", filename: "call.mp3", sizeBytes: 10, mimeType: "audio/mpeg" };
beforeEach(() => {
  st.auth = { keyId: "k1", companyId: "co1", createdBy: "admin-1", scopes: ["read", "upload"] };
  st.rep = { id: REP, status: "active" };
  st.uploadsToday = 0;
  st.apiMade = 1;
  st.prior = null;
  st.priorQueue = [];
  st.claims = [];
  st.claimAnswers = [];
  st.stale = false;
  st.released = [];
  st.call = { id: CALL, agent_id: REP, context: "phone", started_at: "2026-11-27T10:00:00Z", client_label: null, audio_asset_url: null };
  st.info = { sizeBytes: 10, contentType: "audio/mpeg" };
  st.eqs = [];
  st.inserts = [];
  st.updates = [];
  st.updatedRows = [{ id: CALL }];
  st.auditOk = true;
  vi.clearAllMocks();
});

/**
 * Cross-exam round 27: the Idempotency-Key is looked up (earlierCall) BEFORE the hold is taken, and never again after.
 * Request B looks up and finds nothing; request A, which held the key, records its call and gives the key back; B then
 * wins the free hold and makes a second call with the same key. The hold only helps if the lookup is repeated once it is
 * won. priorQueue answers the audit_log lookups in order: the first (before the hold) finds nothing, any later one finds
 * A's call.
 *
 * Fixed in the same round: startHeld looks the key up again once the hold is won.
 */
describe("Idempotency-Key: the lookup is repeated once the hold is won", () => {
  it("JSON: a hold won after another request recorded and released the key replays that call, makes nothing", async () => {
    st.claimAnswers = ["won"];
    st.priorQueue = [null, { object_id: CALL }];
    const r = await CREATE(json(META, "late-winner-01"));
    expect(createSession).not.toHaveBeenCalled();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: CALL, replayed: true });
    expect(st.released).toEqual(["k1:late-winner-01"]);
  });
  it("control: with no earlier call at either lookup, a won hold makes the call (the test above is not vacuous)", async () => {
    st.claimAnswers = ["won"];
    st.priorQueue = [null, null];
    expect((await CREATE(json(META, "late-winner-02"))).status).toBe(201);
    expect(createSession).toHaveBeenCalledTimes(1);
  });
});

describe("Idempotency-Key: a hold is only called stale after ten minutes", () => {
  it("a taken key asks to remove a hold older than 10 minutes, no younger (a live request is never pushed out)", async () => {
    const { releaseStaleOnce } = await import("@/lib/coach/remote/onceClaims");
    st.claimAnswers = ["taken"];
    await CREATE(json(META, "stale-window-1"));
    expect(releaseStaleOnce).toHaveBeenCalledWith(expect.anything(), { scope: "api_upload", key: "k1:stale-window-1", companyId: "co1" }, 10 * 60 * 1000);
  });
});
