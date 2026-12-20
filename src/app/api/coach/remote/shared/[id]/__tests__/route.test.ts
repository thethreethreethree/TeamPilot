import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1", isAdmin: false })) }));
vi.mock("@/lib/storage/assets", () => ({ assetUrlToStoragePath: () => "p", signAssetUrl: vi.fn(async () => "https://signed/a") }));
const st = vi.hoisted(() => ({ grant: null as unknown, audits: [] as unknown[], reads: [] as string[], hidden: false, trims: [] as unknown[] }));
vi.mock("@/lib/coach/remote/trimmedAudio", () => ({ playableAsset: vi.fn(async (a: { active: unknown[]; audioAssetUrl: string | null }) => (a.active.length ? "assets/silenced" : a.audioAssetUrl)) }));
vi.mock("@/lib/coach/remote/trimmedAudioRender", () => ({ makeMissingCopies: vi.fn(async () => {}) }));
vi.mock("@/lib/coach/remote/callGrants", () => ({ activeGrant: vi.fn(async () => st.grant) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: unknown) => (st.audits.push(e), true)) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async () => ({ data: st.hidden, error: null }),
    from: (t: string) => {
      st.reads.push(t);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "in"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: t === "coaching_sessions" ? { agent_id: "rep1", client_label: "Acme", started_at: "2026-11-20T10:00:00Z", audio_asset_url: "assets/a" } : { full_name: "Rae" }, error: null });
      q.then = (res: (v: unknown) => unknown) =>
        res({ data: t === "coaching_transcript_segments_current" ? [{ speaker: "customer", text: "Too pricey", seq: 1, spoken_at: "2026-11-20T10:00:01Z", version: 1 }, { speaker: "customer", text: "My card is 4111", seq: 2, spoken_at: "2026-11-20T10:00:06Z", version: 1 }] : t === "recording_trims" ? st.trims : t === "remote_call_briefs" ? [{ key_points: [{ text: "Price matters", seq: 1 }, { text: "Gave card 4111", seq: 2 }], next_steps: [] }] : t === "call_hides" && st.hidden ? [{ session_id: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e" }] : [], error: null });
      // Paged reads (review 2026-11-26): the first page is the data, later pages empty.
      q.range = (f: number) => new Promise((res) => (q.then as (r: (x: unknown) => unknown) => unknown)((x: unknown) => res(f > 0 ? { data: [], error: null } : x)));
      return q;
    },
  }),
}));
import { GET } from "../route";

const get = () => GET(new Request("http://x") as never, { params: Promise.resolve({ id: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e" }) });
beforeEach(() => {
  st.grant = null;
  st.audits = [];
  st.reads = [];
  st.hidden = false;
  st.trims = [];
});

describe("GET shared call (0336)", () => {
  it("no active grant: 404 and nothing about the call is read", async () => {
    expect((await get()).status).toBe(404);
    expect(st.reads).toEqual([]);
    expect(st.audits).toEqual([]);
  });
  it("an active grant: the call, transcript, highlights and audio — and the open is audited", async () => {
    st.grant = { id: "g1", reason: "training" };
    const j = await (await get()).json();
    expect(j).toMatchObject({ call: { label: "Acme", repName: "Rae" }, reason: "training", audioUrl: "https://signed/a", highlights: { keyPoints: ["Price matters", "Gave card 4111"] } });
    expect(j.transcript).toEqual([{ speaker: "customer", text: "Too pricey", seq: 1 }, { speaker: "customer", text: "My card is 4111", seq: 2 }]);
    expect(st.audits).toEqual([expect.objectContaining({ action: "call.view_granted", objectId: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e", meta: { grantId: "g1" } })]);
  });
  it("the words inside an active trim are left out of a grantee's transcript (review 2026-12-20)", async () => {
    st.grant = { id: "g1", reason: "training" };
    st.trims = [{ id: "t1", start_ms: 5000, end_ms: 9000 }];
    const j = await (await get()).json();
    expect(j.transcript).toEqual([{ speaker: "customer", text: "Too pricey", seq: 1 }]);
    expect(j.trims).toEqual([{ startMs: 5000, endMs: 9000 }]);
    expect(j.highlights.keyPoints).toEqual(["Price matters"]); // the point resting on the trimmed line is left out
  });
  it("a grant doesn't open a call hidden by a company phrase (0337)", async () => {
    st.grant = { id: "g1", reason: "training" };
    st.hidden = true;
    const r = await get();
    expect(r.status).toBe(404);
    expect(st.reads).toEqual(["call_hides", "call_private_marks"]); // only the hide checks (a phrase hide, a private mark, 0418) — nothing of the call's content
  });
});
