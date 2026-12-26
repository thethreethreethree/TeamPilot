import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async () => []) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set<string>()) }));
vi.mock("@/lib/coach/remote/library", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/library")>()),
  shareBySession: vi.fn(),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { shareBySession } from "@/lib/coach/remote/library";
import { GET } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const START = "2026-12-01T10:00:00.000Z";
const at = (s: number) => new Date(Date.parse(START) + s * 1000).toISOString();

let tables: Record<string, unknown[]>;
let filters: Array<{ table: string; col: string; val: unknown }>;
function fakeAdmin() {
  return {
    from(table: string) {
      const chain: Record<string, unknown> = {};
      const res = () => ({ data: tables[table] ?? [], error: null });
      chain.select = () => chain;
      chain.order = () => chain;
      chain.eq = (col: string, val: unknown) => { filters.push({ table, col, val }); return Object.assign(Promise.resolve(res()), chain); };
      chain.in = () => Promise.resolve(res());
      chain.limit = async () => res();
      chain.range = async () => res();
      chain.maybeSingle = async () => ({ data: (tables[table] ?? [])[0] ?? null, error: null });
      return chain;
    },
  };
}
const share = (shareable: boolean) => asMock(shareBySession).mockResolvedValue(new Map([["s1", { pitchId: "p1", share: { shareable } }]]));
const get = (id = ITEM) => GET(new Request(`https://x.test/api/coach/remote/library/${id}/transcript`) as never, { params: Promise.resolve({ itemId: id }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  asMock(resolveApiAuth).mockResolvedValue({ userId: "peer", companyId: "co1" });
  asMock(requireSalesCoachManager).mockResolvedValue(null);
  asMock(treeFilterRepsChecked).mockResolvedValue([]);
  asMock(hiddenFrom).mockResolvedValue(new Set<string>());
  share(true);
  filters = [];
  tables = {
    library_items: [{ id: ITEM, folder_id: "f1", session_id: "s1", snippet_id: "sn1", rep_id: "john" }],
    library_item_removals: [],
    library_folders_current: [{ id: "f1", is_company: true }],
    coaching_sessions: [{ id: "s1", started_at: START }],
    snippets: [{ id: "sn1", start_ms: 10_000, end_ms: 30_000, title: "Not interested" }],
    recording_trims: [],
    recording_trim_restores: [],
    coaching_transcript_segments_current: [
      { speaker: "customer", text: "Before the clip", seq: 1, spoken_at: at(5) },
      { speaker: "customer", text: "I'm not interested", seq: 2, spoken_at: at(12) },
      { speaker: "agent", text: "Totally fair, can I ask one thing", seq: 3, spoken_at: at(15) },
      { speaker: "agent", text: "After the clip", seq: 4, spoken_at: at(40) },
      { speaker: "agent", text: "No time", seq: 5, spoken_at: null },
    ],
  };
  asMock(createAdminClient).mockReturnValue(fakeAdmin());
});

describe("a peer reads an approved clip's words", () => {
  it("returns only the lines inside the clip, with their time, and counts the untimed", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const w = await res.json();
    expect(w.lines.map((l: { text: string }) => l.text)).toEqual(["I'm not interested", "Totally fair, can I ask one thing"]);
    expect(w.lines[0]).toMatchObject({ speaker: "customer", atMs: 12_000 });
    expect(w.lines[1].speaker).toBe("rep");
    expect(w.untimed).toBe(1);
  });
  it("times lines from the recording's own start on a live or dialed call (audio_started_at), as the player does", async () => {
    // The recorder started 20 s after started_at: a line spoken at started_at + 32 s is 12 s into the recording.
    tables.coaching_sessions = [{ id: "s1", started_at: START, audio_started_at: at(20) }];
    tables.coaching_transcript_segments_current = [
      { speaker: "customer", text: "Before the clip", seq: 1, spoken_at: at(25) },
      { speaker: "customer", text: "Inside the clip", seq: 2, spoken_at: at(32) },
      { speaker: "agent", text: "After the clip", seq: 3, spoken_at: at(55) },
    ];
    const w = await (await get()).json();
    expect(w.lines.map((l: { text: string; atMs: number }) => [l.text, l.atMs])).toEqual([["Inside the clip", 12_000]]);
  });
  it("pins the item, folder, session and clip reads to the caller's company", async () => {
    await get();
    for (const t of ["library_items", "library_folders_current", "coaching_sessions", "snippets", "recording_trims"]) {
      expect(filters).toContainEqual({ table: t, col: "company_id", val: "co1" });
    }
  });
  it("leaves out lines inside a manager's cut still in force, and says how many", async () => {
    tables.recording_trims = [{ id: "t1", start_ms: 14_000, end_ms: 20_000, created_at: START, trimmed_by: "m" }];
    const w = await (await get()).json();
    expect(w.lines.map((l: { text: string }) => l.text)).toEqual(["I'm not interested"]);
    expect(w.cutOut).toBe(1);
  });
  it("a restored cut no longer hides its lines", async () => {
    tables.recording_trims = [{ id: "t1", start_ms: 14_000, end_ms: 20_000, created_at: START, trimmed_by: "m" }];
    tables.recording_trim_restores = [{ trim_id: "t1" }];
    expect((await (await get()).json()).lines).toHaveLength(2);
  });
});

describe("the same rule as playing it", () => {
  it("not approved by the rep → 404 for a peer", async () => {
    share(false);
    expect((await get()).status).toBe(404);
  });
  it("in someone's own folder, not the company's → 404 for a peer", async () => {
    tables.library_folders_current = [{ id: "f1", is_company: false }];
    expect((await get()).status).toBe(404);
  });
  it("an item in a manager's own folder is theirs alone: not the call's rep, not another manager over the rep (review 2026-12-20)", async () => {
    tables.library_folders_current = [{ id: "f1", is_company: false, owner_id: "boss" }];
    asMock(resolveApiAuth).mockResolvedValue({ userId: "john", companyId: "co1" });
    expect((await get()).status).toBe(404);
    asMock(resolveApiAuth).mockResolvedValue({ userId: "other-mgr", companyId: "co1" });
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: "other-mgr", companyId: "co1" });
    asMock(treeFilterRepsChecked).mockResolvedValue(["john"]);
    expect((await get()).status).toBe(404);
    asMock(resolveApiAuth).mockResolvedValue({ userId: "boss", companyId: "co1" });
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: "boss", companyId: "co1" });
    expect((await get()).status).toBe(200);
  });
  it("the rep reads their own, approved or not", async () => {
    share(false);
    asMock(resolveApiAuth).mockResolvedValue({ userId: "john", companyId: "co1" });
    expect((await get()).status).toBe(200);
  });
  it("a manager whose tree holds the rep reads it; one whose tree does not, does not", async () => {
    share(false);
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: "peer", companyId: "co1" });
    asMock(treeFilterRepsChecked).mockResolvedValue(["john"]);
    expect((await get()).status).toBe(200);
    asMock(treeFilterRepsChecked).mockResolvedValue([]);
    expect((await get()).status).toBe(404);
    asMock(treeFilterRepsChecked).mockResolvedValue(null); // a failed check: an error, not "not found" (review 2026-12-14)
    expect((await get()).status).toBe(500);
  });
  it("a call hidden from the viewer (a company phrase, or the rep made it private) → 404", async () => {
    asMock(hiddenFrom).mockResolvedValue(new Set(["s1"]));
    expect((await get()).status).toBe(404);
  });
  it("a removed item → 404", async () => {
    tables.library_item_removals = [{ id: 1 }];
    expect((await get()).status).toBe(404);
  });
  it("another company's item → 404", async () => {
    tables.library_items = [];
    expect((await get()).status).toBe(404);
  });
  it("anonymous → 401", async () => {
    asMock(resolveApiAuth).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });
  it("a failed access check is a 500, never the words", async () => {
    asMock(shareBySession).mockRejectedValue(new Error("down"));
    const res = await get();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/interested|down/);
  });
});

describe("a whole call (no clip)", () => {
  it("returns every line; with a cut in force an untimed line is left out rather than risk reading the cut", async () => {
    tables.library_items = [{ id: ITEM, folder_id: "f1", session_id: "s1", snippet_id: null, rep_id: "john" }];
    let w = await (await get()).json();
    expect(w.clip).toBeNull();
    expect(w.lines).toHaveLength(5);
    tables.recording_trims = [{ id: "t1", start_ms: 0, end_ms: 1_000, created_at: START, trimmed_by: "m" }];
    w = await (await get()).json();
    expect(w.lines.map((l: { text: string }) => l.text)).not.toContain("No time");
    expect(w.untimed).toBe(1);
  });
});
