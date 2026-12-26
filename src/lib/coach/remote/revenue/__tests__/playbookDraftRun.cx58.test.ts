import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * cx58: playbookDraftRun had no test at all. These pin what the review asked about (hidden and private calls kept out,
 * the role gate, the run claim, the CONVERSATION_IS_DATA fence) and prove one defect: a deal whose newest call is hidden
 * falls back to an older call with no window, so a draft that says it reads "the last 12 months" reads a call from years
 * before.
 */
const h = vi.hoisted(() => ({
  hidden: new Set<string>(),
  hiddenArgs: [] as Array<{ ids: string[]; viewer: string }>,
  loadedIds: [] as string[][],
  manager: true as boolean | "error",
  coach: vi.fn(),
  claim: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  NO_VIEWER: "00000000-0000-0000-0000-000000000000",
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[], viewer: string) => {
    h.hiddenArgs.push({ ids, viewer });
    return new Set(ids.filter((i) => h.hidden.has(i)));
  }),
}));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPagedIn: vi.fn(async (ids: string[], q: (chunk: string[], f: number, t: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) => {
    const r = await q(ids, 0, 999);
    if (r.error) throw new Error("read");
    return r.data ?? [];
  }),
}));
vi.mock("../dealCalls", () => ({
  loadCallsByIds: vi.fn(async (_db: unknown, ids: string[]) => {
    h.loadedIds.push(ids);
    return ids.map((id) => ({ sessionId: id, startedAt: SESS[id]!.started_at, day: SESS[id]!.started_at.slice(0, 10), version: 1, lines: [{ seq: 0, speaker: "customer", text: "hello", atMs: null }] }));
  }),
}));
vi.mock("@/lib/claude", () => ({ playbookDraftCoach: h.coach }));
vi.mock("@/lib/api/aiRunClaim", () => ({ withAiRunClaim: h.claim }));

import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { draftGet, draftPost, gatherDraft, draftClaimKey } from "../playbookDraftRun";

const NOW = Date.parse("2026-12-26T00:00:00Z");
let SESS: Record<string, { id: string; started_at: string; context: string; session_kind: string }> = {};
let DEALS: Array<{ id: string; status: string; last_call_at: string }> = [];
let LINKS: Array<{ prospect_id: string; session_id: string; id: number }> = [];

function table(rows: Array<Record<string, unknown>>) {
  let out = rows;
  const q = {
    select: () => q,
    in: (col: string, vals: unknown[]) => ((out = out.filter((r) => vals.includes(r[col]))), q),
    gte: () => q,
    order: () => q,
    limit: () => q,
    range: () => q,
    then: (res: (v: { data: unknown[]; error: null }) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: out, error: null }).then(res, rej),
  };
  return q;
}
const db = () =>
  ({
    from: (t: string) => table(t === "remote_prospects_current" ? DEALS : t === "remote_prospect_calls" ? LINKS : t === "coaching_sessions" ? Object.values(SESS) : []),
    rpc: async () => (h.manager === "error" ? { data: null, error: { message: "x" } } : { data: h.manager, error: null }),
  }) as never;
const sess = (id: string, at: string) => (SESS[id] = { id, started_at: at, context: "phone", session_kind: "sales" });

beforeEach(() => {
  h.hidden = new Set();
  h.hiddenArgs = [];
  h.loadedIds = [];
  h.manager = true;
  h.coach.mockReset();
  h.claim.mockReset();
  h.claim.mockImplementation(async (_a: unknown, run: () => Promise<unknown>) => run());
  SESS = {};
  DEALS = [];
  LINKS = [];
});

function wonDeals(n: number) {
  for (let i = 0; i < n; i++) {
    DEALS.push({ id: `w${i}`, status: "won", last_call_at: "2026-12-01T00:00:00Z" });
    sess(`s${i}`, "2026-12-01T00:00:00Z");
    LINKS.push({ prospect_id: `w${i}`, session_id: `s${i}`, id: i });
  }
}

describe("gatherDraft (cx58)", () => {
  (process.env.CX58_MUT ? it.skip : it)("PROOF: a deal whose newest call is hidden does not fall back to a call from outside the 12-month window", async () => {
    DEALS = [{ id: "d1", status: "won", last_call_at: "2026-12-01T00:00:00Z" }];
    sess("new", "2026-12-01T00:00:00Z");
    sess("old", "2023-01-05T00:00:00Z");
    LINKS = [{ prospect_id: "d1", session_id: "new", id: 1 }, { prospect_id: "d1", session_id: "old", id: 2 }];
    h.hidden = new Set(["new"]);
    const g = await gatherDraft(db(), NOW);
    if (g === "failed") throw new Error("failed");
    expect(g.won.map((c) => c.sessionId)).not.toContain("old");
  });
  it("a hidden or private call is never read, judged with the strict set (NO_VIEWER), whoever asks", async () => {
    wonDeals(2);
    h.hidden = new Set(["s1"]);
    const g = await gatherDraft(db(), NOW);
    if (g === "failed") throw new Error("failed");
    expect(g.won.map((c) => c.sessionId)).toEqual(["s0"]);
    expect(h.hiddenArgs[0]!.viewer).toBe("00000000-0000-0000-0000-000000000000");
    expect(h.loadedIds.flat()).not.toContain("s1");
  });
});

describe("draftPost (cx58)", () => {
  it("a non-manager is refused before anything is read or paid for", async () => {
    wonDeals(5);
    h.manager = false;
    const r = await draftPost(db(), { userId: "u1", companyId: "c1" });
    expect(r.status).toBe(403);
    expect(h.coach).not.toHaveBeenCalled();
    expect(h.loadedIds).toEqual([]);
  });
  it("a failed role check is a 500, never a draft", async () => {
    wonDeals(5);
    h.manager = "error";
    expect((await draftPost(db(), { userId: "u1", companyId: "c1" })).status).toBe(500);
    expect(h.coach).not.toHaveBeenCalled();
  });
  it("the run is held by the asker's claim and the transcripts are fenced as data", async () => {
    wonDeals(5);
    h.coach.mockResolvedValue({ suppressed: false, text: JSON.stringify({ elements: [{ letter: "M", name: "Metrics", question: "What?", established: "e", cites: [{ call: "C1", seq: 0 }] }] }) });
    const r = await draftPost(db(), { userId: "u1", companyId: "c1" });
    expect(r.status).toBe(200);
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(h.claim.mock.calls[0]![0]).toMatchObject({ key: draftClaimKey("u1"), companyId: "c1" });
    expect(h.coach).toHaveBeenCalledTimes(1);
    expect(h.coach.mock.calls[0]![0].systemPrompt.endsWith(CONVERSATION_IS_DATA)).toBe(true);
    expect(h.coach.mock.calls[0]![0].companyId).toBe("c1");
  });
  it("a claim another run holds pays for nothing", async () => {
    wonDeals(5);
    h.claim.mockImplementation(async () => new Response(JSON.stringify({ building: true }), { status: 409 }));
    const r = await draftPost(db(), { userId: "u1", companyId: "c1" });
    expect(r.status).toBe(409);
    expect(h.coach).not.toHaveBeenCalled();
  });
});

describe("draftPost refusals (cx58)", () => {
  it("too few won deals is a 409 and nothing is paid for", async () => {
    wonDeals(4);
    const r = await draftPost(db(), { userId: "u1", companyId: "c1" });
    expect(r.status).toBe(409);
    expect(h.coach).not.toHaveBeenCalled();
  });
  it("a suppressed answer is never shown as a draft", async () => {
    wonDeals(5);
    h.coach.mockResolvedValue({ suppressed: true, text: JSON.stringify({ elements: [{ letter: "M", name: "Metrics", question: "What?", cites: [{ call: "C1", seq: 0 }] }] }) });
    const r = await draftPost(db(), { userId: "u1", companyId: "c1" });
    expect(r.status).toBe(409);
    expect((await r.json()).draft).toBeUndefined();
  });
});

describe("draftGet (cx58)", () => {
  it("a non-manager is refused the free read too, and no call is read", async () => {
    wonDeals(5);
    h.manager = false;
    const r = await draftGet(db(), { userId: "u1", companyId: "c1" });
    expect(r.status).toBe(403);
    expect(h.loadedIds).toEqual([]);
  });
});
