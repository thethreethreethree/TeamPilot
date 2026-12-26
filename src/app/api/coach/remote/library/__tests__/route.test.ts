import { signAssetUrls } from "@/lib/storage/assets";
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/library (RSS Phase 5). Pins the consent rule: a peer receives a company item only while the
 * rep's consent stands, and never learns an unapproved one exists; the rep and a manager the tree allows see it
 * with its approval state; removed items are gone; peers cannot add to the company library.
 */
// 0337: no call is hidden in these tests (the hide's own rules are tested in hidePhrases.test.ts).
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()), hiddenInCompanyFrom: vi.fn(async () => new Set()) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const who = vi.hoisted(() => ({ userId: "peer", manager: false, tree: [] as string[], treeFails: false }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: who.userId, companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (who.manager ? { userId: who.userId, companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => (who.treeFails ? null : ids.filter((i) => who.tree.includes(i)))) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: "s1", companyId: "co1", agentId: "rep1", audioDurationSeconds: 60, endedAt: null, startedAt: "2026-11-20T10:00:00Z" })) }));
const copies = vi.hoisted(() => ({ exist: new Set<string>() }));
vi.mock("@/lib/storage/assets", () => ({
  ASSETS_BUCKET: "assets",
  assetUrlToStoragePath: (u: string | null) => (u && u.startsWith("assets/") ? u.slice(7) : u ? "p" : null),
  getAssetObjectInfo: vi.fn(async (p: string) => (copies.exist.has(p) ? { sizeBytes: 10, contentType: "audio/mpeg" } : null)),
  signAssetUrls: vi.fn(async (paths: string[]) => new Map(paths.map((p) => [p, p.includes("/clip-") ? `https://signed/${p}` : "https://signed/a"]))),
}));
const bg = vi.hoisted(() => ({ clips: [] as unknown[] }));
vi.mock("@/lib/coach/remote/trimmedAudioRender", () => ({
  makeMissingCopies: vi.fn(async () => undefined),
  makeMissingClipCopies: vi.fn(async (items: unknown[]) => void bg.clips.push(...items)),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));
const consent = vi.hoisted(() => ({ s1: false, s2: true }));
vi.mock("@/lib/coach/remote/library", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/library")>()),
  shareBySession: vi.fn(async (_a: unknown, _c: string, ids: string[]) =>
    new Map(ids.map((id) => [id, { pitchId: `p-${id}`, share: { shareable: consent[id as "s1" | "s2"] ?? false } }])),
  ),
}));

const failRead = { table: "" };
const inSizes: Array<[string, number]> = [];
const DATA: Record<string, unknown[]> = {
  library_folders: [{ id: "f1", owner_id: "mgr1", is_company: true, name: "Team examples" }],
  library_items: [
    { id: "i1", folder_id: "f1", session_id: "s1", snippet_id: null, rep_id: "rep1", note: null, added_by: "mgr1", created_at: "2026-11-20T10:00:00Z" },
    { id: "i2", folder_id: "f1", session_id: "s2", snippet_id: null, rep_id: "rep2", note: null, added_by: "mgr1", created_at: "2026-11-20T09:00:00Z" },
    { id: "i3", folder_id: "f1", session_id: "s2", snippet_id: null, rep_id: "rep2", note: null, added_by: "mgr1", created_at: "2026-11-20T08:00:00Z" },
  ],
  library_item_removals: [{ item_id: "i3" }],
  coaching_sessions: [{ id: "s1", client_label: "Acme", context: "phone", started_at: "x", audio_asset_url: "assets/a" }, { id: "s2", client_label: "Beta", context: "video", started_at: "x", audio_asset_url: "assets/b" }],
  profiles: [{ id: "rep1", full_name: "Rae" }, { id: "rep2", full_name: "Sam" }, { id: "mgr1", full_name: "Mo" }],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    // 0337: no call is hidden in these tests; the default company folder (0365) is f1.
    rpc: async (name: string) => ({ data: name === "rss_library_folder_find_or_create" ? "f1" : false, error: null }),
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit", "insert", "is"]) b[m] = () => b;
      b.in = (_c: string, v: unknown[]) => (inSizes.push([t, v.length]), b);
      // An insert hands back its new row's id (the add path reads it); every other single read finds nothing.
      let inserted = false;
      b.insert = () => ((inserted = true), b);
      b.maybeSingle = async () => ({ data: inserted ? { id: `new-${t}` } : null, error: null });
      // 0360: folders are read through library_folders_current (current parent = parent here).
      const rows = () => (t === "library_folders_current" ? ((DATA.library_folders ?? []) as Array<Record<string, unknown>>).map((f) => ({ ...f, current_parent_id: f.parent_id ?? null })) : DATA[t] ?? []);
      b.then = (res: (v: unknown) => unknown) => res(failRead.table === t ? { data: null, error: { message: "down" } } : { data: rows(), error: null });
      b.range = async (f: number) => (failRead.table === t ? { data: null, error: { message: "down" } } : { data: f > 0 ? [] : rows(), error: null }); // paged reads (0346 events)
      return b;
    },
  }),
}));

import { GET, POST } from "../route";
const get = async () => (await GET(new Request("http://t/x?scope=company") as never)).json();

beforeEach(() => {
  failRead.table = "";
  vi.mocked(signAssetUrls).mockClear();
  copies.exist = new Set();
  bg.clips = [];
  who.userId = "peer";
  who.manager = false;
  who.tree = [];
  who.treeFails = false;
});

describe("GET company library", () => {
  it("a peer gets only approved, non-removed items — the unapproved one is not even mentioned", async () => {
    const body = await get();
    expect(body.items.map((i: { id: string }) => i.id)).toEqual(["i2"]);
    expect(body.items[0]).toMatchObject({ approved: true, canOpenCall: false, audioUrl: "https://signed/a" });
    // Signed in ONE storage request for the page, never one per item; the raw asset path is not sent to the client.
    expect(vi.mocked(signAssetUrls)).toHaveBeenCalledTimes(1);
    expect(body.items[0]).not.toHaveProperty("audioAsset");
  });
  it("a peer hearing an approved CLIP gets the clip's own copy, never the whole recording (review 2026-12-14)", async () => {
    const saved = { items: DATA.library_items, snippets: DATA.snippets };
    DATA.library_items = [{ id: "c1", folder_id: "f1", session_id: "s2", snippet_id: "sn1", rep_id: "rep2", note: null, added_by: "mgr1", created_at: "2026-11-20T11:00:00Z" }];
    DATA.snippets = [{ id: "sn1", start_ms: 5000, end_ms: 20000, title: "Price objection" }];
    try {
      // Not made yet: no audio, said to be preparing, and the copy is made in the background from the recording.
      let item = (await get()).items[0];
      expect(item).toMatchObject({ id: "c1", canOpenCall: false, clipOnly: true, preparing: true, audioUrl: null });
      expect(bg.clips).toEqual([{ companyId: "co1", sessionId: "s2", sourcePath: "b", range: { startMs: 5000, endMs: 20000 } }]);
      // Made: only the clip's copy is signed.
      copies.exist.add("co1/s2/trimmed/clip-5000-20000.mp3");
      item = (await get()).items[0];
      expect(item).toMatchObject({ clipOnly: true, preparing: false, audioUrl: "https://signed/co1/s2/trimmed/clip-5000-20000.mp3" });
      const signed = vi.mocked(signAssetUrls).mock.calls.flatMap((c) => c[0] as string[]);
      expect(signed).not.toContain("b");
    } finally {
      DATA.library_items = saved.items ?? [];
      DATA.snippets = saved.snippets as unknown[];
    }
  });
  it("a call a manager trimmed is listed without its audio (trims, 0284); a restored trim plays again", async () => {
    DATA.recording_trims = [{ id: "t1", session_id: "s2", start_ms: 1000, end_ms: 2000, created_at: "x", trimmed_by: "mgr1" }];
    try {
      const cut = (await get()).items[0];
      expect(cut).toMatchObject({ id: "i2", trimmed: true, audioUrl: null });
      DATA.recording_trim_restores = [{ trim_id: "t1" }];
      expect((await get()).items[0]).toMatchObject({ id: "i2", trimmed: false, audioUrl: "https://signed/a" });
    } finally {
      delete DATA.recording_trims;
      delete DATA.recording_trim_restores;
    }
  });
  it("the rep sees their own unapproved item, marked as waiting", async () => {
    who.userId = "rep1";
    const body = await get();
    expect(body.items.find((i: { id: string }) => i.id === "i1")).toMatchObject({ approved: false, canOpenCall: true });
  });
  it("a call started without the rubric says so instead of waiting on an approval that can never come (supervisor 2026-12-20)", async () => {
    who.userId = "rep1";
    const saved = DATA.coaching_sessions ?? [];
    DATA.coaching_sessions = [{ ...(saved[0] as object), rubric_scored: false }, saved[1]];
    try {
      const items = (await get()).items as Array<{ id: string; notRubric: boolean }>;
      expect(items.find((i) => i.id === "i1")?.notRubric).toBe(true);
      expect(items.find((i) => i.id === "i2")?.notRubric).toBe(false);
    } finally {
      DATA.coaching_sessions = saved;
    }
  });
  it("a manager sees what the tree allows, approved or not", async () => {
    who.userId = "mgr1";
    who.manager = true;
    who.tree = ["rep1"];
    const ids = (await get()).items.map((i: { id: string }) => i.id);
    expect(ids).toEqual(["i1", "i2"]); // i2 via consent, i1 via the tree
  });
  it("a failed tree check is a 503, not a library missing the calls the tree allows (review 2026-12-14)", async () => {
    who.userId = "mgr1";
    who.manager = true;
    who.treeFails = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(new Request("http://t/x?scope=company") as never)).status).toBe(503);
  });
});

describe("POST add", () => {
  it("a non-manager cannot add to the company library", async () => {
    const res = await POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ action: "add", scope: "company", sessionId: "s1" }) }) as never);
    expect(res.status).toBe(403);
  });
  it("the rep saving their own no-rubric call to the company library is told the team can't hear it (supervisor 2026-12-20)", async () => {
    who.userId = "rep1";
    who.manager = true;
    const { getSession } = await import("@/lib/data/salesCoach");
    vi.mocked(getSession).mockResolvedValueOnce({ id: "s1", companyId: "co1", agentId: "rep1", audioDurationSeconds: 60, endedAt: null, startedAt: "2026-11-20T10:00:00Z", rubricScored: false } as never);
    const res = await POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ action: "add", scope: "company", sessionId: "s1" }) }) as never);
    const j = await res.json();
    expect(j.needsApproval).toBe(false);
    expect(j.teamCantHear).toBe(true);
  });
  it("a clip shorter than a second is refused with the reason", async () => {
    const res = await POST(
      new Request("http://t/x", { method: "POST", body: JSON.stringify({ action: "add", scope: "mine", sessionId: "s1", clip: { startMs: 0, endMs: 500, title: "x" } }) }) as never,
    );
    expect(res.status).toBe(400);
  });
});

describe("GET — an archived folder (0346, F12.6)", () => {
  it("its items leave the list; the folder is listed as archived so it can be restored", async () => {
    DATA.library_folder_events = [{ id: 1, folder_id: "f1", kind: "archive" }];
    who.userId = "mgr1";
    who.manager = true;
    who.tree = ["rep1", "rep2"];
    const body = await get();
    delete DATA.library_folder_events;
    expect(body.items).toEqual([]);
    expect(body.folders).toEqual([{ id: "f1", name: "Team examples", parentId: null, archived: true, insideArchived: false, canArchive: true }]);
  });
});

describe("GET — every item is read; removals before the cap (2026-11-26)", () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, k) => ({ id: `m${String(k).padStart(3, "0")}`, folder_id: "f1", session_id: "s2", snippet_id: null, rep_id: "rep2", note: null, added_by: "mgr1", created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, k)).toISOString() }));
  const run = async (n: number, removed: string[]) => {
    const saved = { items: DATA.library_items ?? [], removals: DATA.library_item_removals ?? [] };
    DATA.library_items = many(n);
    DATA.library_item_removals = removed.map((item_id) => ({ item_id }));
    who.userId = "mgr1";
    who.manager = true;
    who.tree = ["rep2"];
    try {
      return await get();
    } finally {
      DATA.library_items = saved.items ?? [];
      DATA.library_item_removals = saved.removals;
    }
  };
  it("302 items with the 2 newest removed: all 300 others shown, nothing said to be missing", async () => {
    const body = await run(302, ["m301", "m300"]);
    expect(body.items).toHaveLength(300);
    expect(body.items.map((i: { id: string }) => i.id)).not.toContain("m301");
    expect(body.truncated).toBe(false);
  });
  it("more than 300 remaining: the newest 300 are shown and the page is told there are more", async () => {
    const body = await run(305, ["m304"]);
    expect(body.items).toHaveLength(300);
    expect(body.items[0].id).toBe("m303"); // newest remaining first
    expect(body.truncated).toBe(true);
  });
  it("a teammate still gets an older approved clip behind 301 newer items they may not see (review 2026-12-15)", async () => {
    const saved = { items: DATA.library_items ?? [], removals: DATA.library_item_removals ?? [] };
    // s1 is not approved (consent.s1 = false); s2 is. The approved item is the OLDEST.
    DATA.library_items = [
      ...Array.from({ length: 301 }, (_, k) => ({ id: `u${k}`, folder_id: "f1", session_id: "s1", snippet_id: null, rep_id: "rep1", note: null, added_by: "mgr1", created_at: new Date(Date.UTC(2026, 10, 21, 0, 0, k)).toISOString() })),
      { id: "old", folder_id: "f1", session_id: "s2", snippet_id: null, rep_id: "rep2", note: null, added_by: "mgr1", created_at: "2026-11-01T00:00:00Z" },
    ];
    DATA.library_item_removals = [];
    try {
      const body = await get();
      expect(body.items.map((i: { id: string }) => i.id)).toEqual(["old"]);
      // Nothing more this teammate could see: the page must not say the list is cut short.
      expect(body.truncated).toBe(false);
    } finally {
      DATA.library_items = saved.items;
      DATA.library_item_removals = saved.removals;
    }
  });
});

describe("GET — folder usage for managers (F12.9, 2026-11-26)", () => {
  it("a manager sees how many people other than the rep played each company call; a peer sees no count", async () => {
    DATA.listen_events = [
      { id: 1, session_id: "s2", listener_id: "rep2", created_at: "2026-11-21T00:00:00Z" }, // the rep replaying their own call — not counted
      { id: 2, session_id: "s2", listener_id: "mgr1", created_at: "2026-11-21T00:00:00Z" },
      { id: 3, session_id: "s2", listener_id: "mgr1", created_at: "2026-11-22T00:00:00Z" }, // the same person twice counts once
      { id: 4, session_id: "s2", listener_id: "peer", created_at: "2026-11-21T00:00:00Z" },
      { id: 5, session_id: "s2", listener_id: "early", created_at: "2026-11-20T07:00:00Z" }, // before it was first saved (08:00) — not counted
    ];
    try {
      who.userId = "mgr1";
      who.manager = true;
      who.tree = ["rep1", "rep2"];
      const body = await get();
      const byId = Object.fromEntries(body.items.map((i: { id: string; heardBy: number | null }) => [i.id, i.heardBy]));
      expect(byId).toEqual({ i1: 0, i2: 2 });
      who.userId = "peer";
      who.manager = false;
      who.tree = [];
      const peer = await get();
      expect(peer.items.every((i: { heardBy: number | null }) => i.heardBy === null)).toBe(true);
    } finally {
      delete DATA.listen_events;
    }
  });
});

describe("a large library (review 2026-12-20)", () => {
  it("reads its calls and names in chunks, never one .in() of every id", async () => {
    const saved = { items: DATA.library_items ?? [], sessions: DATA.coaching_sessions ?? [] };
    DATA.library_items = Array.from({ length: 150 }, (_, i) => ({ id: `L${i}`, folder_id: "f1", session_id: `S${i}`, snippet_id: null, rep_id: "rep1", note: null, added_by: "mgr1", created_at: "2026-11-20T10:00:00Z" }));
    DATA.coaching_sessions = Array.from({ length: 150 }, (_, i) => ({ id: `S${i}`, client_label: "Acme", context: "phone", started_at: "x", audio_asset_url: null }));
    who.userId = "mgr1";
    who.manager = true;
    who.tree = ["rep1"];
    inSizes.length = 0;
    try {
      const body = await get();
      expect(body.items).toHaveLength(150);
      const big = inSizes.filter(([t, n]) => (t === "coaching_sessions" || t === "profiles") && n > 100);
      expect(big).toEqual([]);
    } finally {
      DATA.library_items = saved.items;
      DATA.coaching_sessions = saved.sessions;
    }
  });
});

describe("a failed call or clip read (review 2026-12-14)", () => {
  it("a failed calls read is a 500, not items with no call behind them", async () => {
    failRead.table = "coaching_sessions";
    const res = await GET(new Request("http://t/x?scope=company") as never);
    expect(res.status).toBe(500);
  });
  it("a failed consent read is a 500, never 'nobody approved' (review 2026-12-15)", async () => {
    const { shareBySession } = await import("@/lib/coach/remote/library");
    vi.mocked(shareBySession).mockRejectedValueOnce(new Error("[library] share read failed: down"));
    const res = await GET(new Request("http://t/x?scope=company") as never);
    expect(res.status).toBe(500);
  });
});
