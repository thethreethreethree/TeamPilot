import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * openListenItem / itemListenNeed (RSS Phase 24; 0428): the course grants nothing the library wouldn't — a removed item,
 * one outside a company folder, one hidden from the rep, or one the consent verdict says peers can't hear is refused;
 * the rep's own call always plays. A length that isn't known is said, not guessed.
 */
vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  hidden: new Set<string>(),
  shareable: true,
  manager: false,
  tree: [] as string[],
}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/library", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/library")>()),
  shareBySession: vi.fn(async (_a: unknown, _c: string, ids: string[]) => new Map(ids.map((id) => [id, { pitchId: null, share: { shareable: st.shareable } }]))),
}));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids.filter((i) => st.tree.includes(i))) }));
vi.mock("@/lib/storage/assets", () => ({
  assetUrlToStoragePath: (u: string | null) => (u?.startsWith("storage:") ? u.slice(8) : null),
  signAssetUrl: vi.fn(async ({ storagePath }: { storagePath: string }) => `https://signed/${storagePath}`),
}));
// Review 2026-12-13: a call with active trims plays only its silenced copy; `copy` says whether it exists yet.
const cp = vi.hoisted(() => ({ copy: false, made: [] as unknown[] }));
vi.mock("../trimmedAudio", () => ({
  playableAsset: vi.fn(async (a: { audioAssetUrl: string | null; active: unknown[] }) => (!a.active.length ? a.audioAssetUrl : cp.copy ? "storage:co1/s1/trimmed/x.mp3" : null)),
}));
vi.mock("../trimmedAudioRender", () => ({ makeMissingCopies: vi.fn(async (items: unknown[]) => void cp.made.push(...items)) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (f: () => unknown) => void f() }));

import { itemListenNeed, openListenItem } from "../lessonListenServer";

const admin = {
  from: (t: string) => {
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.limit = () => q;
    q.order = () => q;
    q.range = async (from: number) => ({ data: from > 0 ? [] : (st.tables[t] ?? []).filter((r) => filters.every((f) => f(r))), error: null });
    q.eq = (k: string, v: unknown) => (filters.push((r) => r[k] === v), q);
    q.in = (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q);
    const rows = () => (st.tables[t] ?? []).filter((r) => filters.every((f) => f(r)));
    q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
    q.then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: rows(), error: null }));
    return q;
  },
} as never;
const open = (userId = "rep2", itemId = "li1") => openListenItem({ req: new Request("http://t/x"), admin, companyId: "co1", userId, itemId });

beforeEach(() => {
  st.hidden = new Set();
  st.shareable = true;
  st.manager = false;
  st.tree = [];
  st.tables = {
    library_items: [
      { id: "li1", company_id: "co1", folder_id: "f1", session_id: "s1", snippet_id: "sn1", rep_id: "rep1" },
      { id: "li2", company_id: "co1", folder_id: "f1", session_id: "s2", snippet_id: null, rep_id: "rep1" },
      { id: "li3", company_id: "co1", folder_id: "f2", session_id: "s1", snippet_id: null, rep_id: "rep1" },
    ],
    snippets: [{ id: "sn1", company_id: "co1", start_ms: 5000, end_ms: 65000 }],
    coaching_sessions: [
      { id: "s1", company_id: "co1", audio_duration_seconds: 900, audio_asset_url: "storage:calls/s1.webm" },
      { id: "s2", company_id: "co1", audio_duration_seconds: null, audio_asset_url: "storage:calls/s2.webm" },
    ],
    library_folders: [{ id: "f1", company_id: "co1", is_company: true }, { id: "f2", company_id: "co1", is_company: false }],
    library_item_removals: [],
    recording_trims: [],
    recording_trim_restores: [],
  };
});

describe("openListenItem", () => {
  it("a peer hears an approved clip in a company folder: signed audio, the clip's bounds and length", async () => {
    expect(await open()).toEqual({ ok: true, audioUrl: "https://signed/calls/s1.webm", startMs: 5000, endMs: 65000, needMs: 60000 });
  });
  it("refused for a peer when consent doesn't allow sharing; the call's own rep still hears it", async () => {
    st.shareable = false;
    expect(await open()).toMatchObject({ ok: false, status: 404 });
    expect(await open("rep1")).toMatchObject({ ok: true });
  });
  it("a manager whose tree reaches the rep hears an unapproved call (the library's verdict); one whose tree doesn't, can't", async () => {
    st.shareable = false;
    st.manager = true;
    expect(await open("m")).toMatchObject({ ok: false });
    st.tree = ["rep1"];
    expect(await open("m")).toMatchObject({ ok: true });
  });
  it("a failed tree check is \"try again\", never \"isn't available to you\" (review 2026-12-14)", async () => {
    st.shareable = false;
    st.manager = true;
    const { treeFilterRepsChecked } = await import("@/lib/api/treeAccess");
    vi.mocked(treeFilterRepsChecked).mockResolvedValueOnce(null);
    expect(await open("m")).toMatchObject({ ok: false, status: 500 });
  });
  it("refused: removed from the library, hidden from this rep, or not in a company folder", async () => {
    st.tables.library_item_removals = [{ company_id: "co1", item_id: "li1" }];
    expect(await open()).toMatchObject({ ok: false, status: 404 });
    st.tables.library_item_removals = [];
    st.hidden = new Set(["s1"]);
    expect(await open()).toMatchObject({ ok: false, status: 404 });
    st.hidden = new Set();
    expect(await open("rep2", "li3")).toMatchObject({ ok: false, status: 404 });
  });
  it("a whole call with no known audio length is said, not guessed (409)", async () => {
    expect(await open("rep2", "li2")).toMatchObject({ ok: false, status: 409 });
  });
});

describe("itemListenNeed", () => {
  it("each item's length: a clip's span, a call's audio length, null when unknown", async () => {
    const m = await itemListenNeed(admin, "co1", ["li1", "li2", "li3"]);
    expect(m && Object.fromEntries(m)).toEqual({ li1: 60000, li2: null, li3: 900000 });
  });
});

describe("openListenItem — trims (0284)", () => {
  const trim = (id: string, start_ms: number, end_ms: number) => ({ id, company_id: "co1", session_id: "s1", start_ms, end_ms, created_at: "2026-12-01T00:00:00Z", trimmed_by: "m" });
  it("a trim inside the clip: not handed out, and said", async () => {
    st.tables.recording_trims = [trim("t1", 10_000, 20_000)];
    expect(await open()).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/cut by a manager/) });
  });
  it("a trim outside the clip plays only the silenced copy — withheld and requested until it exists", async () => {
    cp.copy = false;
    cp.made = [];
    st.tables.recording_trims = [trim("t1", 70_000, 80_000)];
    expect(await open()).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/being prepared/) });
    expect(cp.made).toHaveLength(1);
    cp.copy = true;
    expect(await open()).toMatchObject({ ok: true, audioUrl: expect.stringContaining("/trimmed/") });
  });
  it("an outside recording with a cut: a permanent answer, never \"try again\", and no copy asked for (review 2026-12-13)", async () => {
    cp.copy = false;
    cp.made = [];
    st.tables.coaching_sessions = [{ id: "s1", company_id: "co1", audio_duration_seconds: 900, audio_asset_url: "https://elsewhere.example/s1.mp3" }];
    st.tables.recording_trims = [trim("t1", 70_000, 80_000)];
    const r = await open();
    expect(r).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/stored outside EloState/) });
    expect(cp.made).toEqual([]);
  });
  it("a restored trim plays the recording itself", async () => {
    st.tables.recording_trims = [trim("t2", 10_000, 20_000)];
    st.tables.recording_trim_restores = [{ trim_id: "t2", company_id: "co1" }];
    expect(await open()).toMatchObject({ ok: true });
  });
});
