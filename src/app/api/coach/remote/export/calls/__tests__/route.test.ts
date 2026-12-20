import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/export/calls (C-SEC-26): one page of the company's calls for the export, company admins only.
 * Hidden calls skipped; trimmed recordings get no link; any failed read stops the page; each page audited.
 */
type Rec = { table: string; ops: Array<[string, unknown[]]> };
const A = "aaaaaaaa-1111-4222-8333-444455556666";
const B = "bbbbbbbb-1111-4222-8333-444455556666";
const C = "cccccccc-1111-4222-8333-444455556666";
const st = vi.hoisted(() => ({
  auth: null as unknown,
  hidden: new Set<string>(),
  hiddenFails: false,
  sessions: [] as Array<Record<string, unknown>>,
  failSegs: false,
  trims: [] as Array<Record<string, unknown>>,
  restores: [] as Array<Record<string, unknown>>,
  queries: [] as Rec[],
  signed: [] as Array<{ paths: string[]; secs: number }>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenFrom: vi.fn(async () => {
    if (st.hiddenFails) throw new Error("boom");
    return st.hidden;
  }),
}));
vi.mock("@/lib/storage/assets", () => ({
  assetUrlToStoragePath: (u: string | null) => (u && u.startsWith("assets/") ? u.slice(7) : null),
  signAssetUrls: vi.fn(async (paths: string[], secs: number) => {
    st.signed.push({ paths, secs });
    return new Map(paths.map((p) => [p, p === "broken.webm" ? null : `https://signed.example/${p}`]));
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const rec: Rec = { table, ops: [] };
      st.queries.push(rec);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "eq", "or", "order"]) q[m] = (...a: unknown[]) => (rec.ops.push([m, a]), q);
      q.limit = async (...a: unknown[]) => (rec.ops.push(["limit", a]), { data: st.sessions, error: null });
      q.range = async (from: number) => {
        if (from > 0) return { data: [], error: null };
        if (table === "coaching_transcript_segments_current")
          return st.failSegs
            ? { data: null, error: { message: "boom" } }
            : { data: [{ id: 1, session_id: A, seq: 0, speaker: "agent", text: "Hi", spoken_at: "2026-12-18T10:00:05Z" }], error: null };
        if (table === "remote_prospect_calls") return { data: [{ id: 1, session_id: A, prospect_id: "deal-1" }], error: null };
        if (table === "profiles") return { data: [{ id: "r1", full_name: "Dana" }], error: null };
        if (table === "recording_trims") return { data: st.trims, error: null };
        if (table === "pitch_scores")
          return {
            data: [
              { id: "p-old", session_id: A, total: 40, band: "Developing", qualifying: false, created_at: "2026-12-18T11:00:00Z" },
              { id: "p-new", session_id: A, total: "82.5", band: "Strong", qualifying: true, created_at: "2026-12-18T12:00:00Z" },
            ],
            error: null,
          };
        if (table === "recording_trim_restores") return { data: st.restores, error: null };
        return { data: [], error: null };
      };
      return q;
    },
  }),
}));
import { GET } from "../route";
import { recordAudit } from "@/lib/audit/recordAudit";
const get = (q = "") => GET(new Request(`http://x/api/coach/remote/export/calls${q}`) as never);
const session = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  agent_id: "r1",
  context: "phone",
  started_at: "2026-12-18T10:00:00.000+00:00",
  ended_at: null,
  outcome: null,
  client_label: "Acme",
  audio_asset_url: `assets/${id}.webm`,
  audio_started_at: null,
  ...over,
});

beforeEach(() => {
  st.auth = { userId: "admin1", companyId: "co1", isAdmin: true };
  st.hidden = new Set();
  st.hiddenFails = false;
  st.sessions = [session(A), session(B, { audio_asset_url: null }), session(C)];
  st.failSegs = false;
  st.trims = [];
  st.restores = [];
  st.queries = [];
  st.signed = [];
  vi.mocked(recordAudit).mockClear();
});

describe("company export page", () => {
  it("is for company admins only", async () => {
    st.auth = { userId: "m1", companyId: "co1", isAdmin: false };
    expect((await get()).status).toBe(403);
    st.auth = null;
    expect((await get()).status).toBe(401);
    expect(st.queries).toHaveLength(0);
  });

  it("returns each call with its transcript, deal, rep and a 24-hour recording link, company-pinned and audited", async () => {
    const j = await (await get()).json();
    expect(j.next).toBeNull();
    expect(j.calls).toHaveLength(3);
    expect(j.calls[0]).toMatchObject({ id: A, rep: "Dana", dealId: "deal-1", recording: { url: `https://signed.example/${A}.webm` } });
    expect(j.calls[0].transcript).toBe("Acme — 2026-12-18\n\n[0:05] Rep: Hi\n");
    expect(j.calls[1]).toMatchObject({ id: B, transcript: null, recording: { none: "no recording" } });
    expect(st.signed[0]!.secs).toBe(24 * 3600);
    const sess = st.queries.find((q) => q.table === "coaching_sessions")!;
    expect(sess.ops).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(sess.ops).toContainEqual(["in", ["context", ["phone", "video"]]]);
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "session.export", objectType: "company_export", meta: expect.objectContaining({ calls: 3, links: 2, first: true }) }));
  });

  it("skips calls hidden from the admin, read as that admin", async () => {
    st.hidden = new Set([C]);
    const j = await (await get()).json();
    expect(j.calls.map((c: { id: string }) => c.id)).toEqual([A, B]);
    expect(j.skippedHidden).toBe(1);
    // Judged for this page's calls only, as this admin.
    const { hiddenFrom } = await import("@/lib/coach/remote/hidePhrases");
    expect(vi.mocked(hiddenFrom).mock.calls.at(-1)!.slice(1)).toEqual([[A, B, C], "admin1"]);
  });

  it("gives no link for a recording with an active trim, and a link again once the trim is restored", async () => {
    st.trims = [{ id: "t1", session_id: A, start_ms: 0, end_ms: 5000, created_at: "x", trimmed_by: "m1" }];
    let j = await (await get()).json();
    expect(j.calls[0].recording).toEqual({ none: "trimmed" });
    expect(st.signed[0]!.paths).not.toContain(`${A}.webm`);
    st.restores = [{ id: 1, trim_id: "t1" }];
    j = await (await get()).json();
    expect(j.calls[0].recording).toEqual({ url: `https://signed.example/${A}.webm` });
  });

  it("a link storage refuses is named, not silently missing", async () => {
    st.sessions = [session(A, { audio_asset_url: "assets/broken.webm" })];
    const j = await (await get()).json();
    expect(j.calls[0].recording).toEqual({ none: "link failed" });
  });

  it("pages newest first with a keyset cursor, and says where the next page starts", async () => {
    st.sessions = Array.from({ length: 10 }, (_, i) => session(`${String(i).padStart(8, "0")}-1111-4222-8333-444455556666`));
    const j = await (await get()).json();
    expect(j.next).toBe(`2026-12-18T10:00:00.000+00:00|00000009-1111-4222-8333-444455556666`);
    st.queries = [];
    await get(`?cursor=${encodeURIComponent(j.next)}`);
    const sess = st.queries.find((q) => q.table === "coaching_sessions")!;
    expect(sess.ops.find(([m]) => m === "or")![1][0]).toBe(`started_at.lt."2026-12-18T10:00:00.000+00:00",and(started_at.eq."2026-12-18T10:00:00.000+00:00",id.lt.00000009-1111-4222-8333-444455556666)`);
    expect(sess.ops.at(-1)).toEqual(["limit", [10]]);
  });

  it("refuses a malformed cursor, and stops on a failed read rather than returning a short page", async () => {
    expect((await get("?cursor=x")).status).toBe(400);
    st.failSegs = true;
    expect((await get()).status).toBe(500);
    st.failSegs = false;
    st.hiddenFails = true;
    expect((await get()).status).toBe(500);
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("each call carries its latest Pitch Score, company-pinned; an unscored call has none", async () => {
    const j = await (await get()).json();
    expect(j.calls[0].score).toEqual({ total: 82.5, band: "Strong", counted: true });
    expect(j.calls[1].score).toBeNull();
    const q = st.queries.find((x) => x.table === "pitch_scores")!;
    expect(q.ops).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(JSON.stringify(q.ops)).not.toContain("transcript");
  });
});
