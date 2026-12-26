import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/coach/pitchScore/readPitchPeriod", () => ({ readPitchPeriod: vi.fn() }));
vi.mock("@/lib/coach/pitchScore/scoreVisibility", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/pitchScore/scoreVisibility")>()),
  companyVisibility: vi.fn(async () => ({ door: "rep_and_managers", remote: "rep_and_managers" })),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { recordAudit } from "@/lib/audit/recordAudit";
import { readPitchPeriod } from "@/lib/coach/pitchScore/readPitchPeriod";
import { companyVisibility } from "@/lib/coach/pitchScore/scoreVisibility";
import { GET, POST } from "../route";
import { POST as CANCEL } from "../[id]/cancel/route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const CID = "99999999-9999-4999-8999-999999999999";
const day = 86_400_000;

let tables: Record<string, unknown[]>;
let filters: Array<{ table: string; op: string; col: string; val: unknown }>;
let inserts: Array<{ table: string; row: Record<string, unknown> }>;
let insertError: Record<string, { code: string; message: string } | undefined>;

function fakeAdmin() {
  return {
    from(table: string) {
      const chain: Record<string, unknown> = {};
      const res = () => ({ data: tables[table] ?? [], error: null });
      chain.select = () => chain;
      chain.order = () => chain;
      chain.eq = (col: string, val: unknown) => { filters.push({ table, op: "eq", col, val }); return chain; };
      chain.in = (col: string, val: unknown) => { filters.push({ table, op: "in", col, val }); return Object.assign(Promise.resolve(res()), chain); };
      chain.limit = async () => res();
      chain.range = async () => res();
      chain.maybeSingle = async () => ({ data: (tables[table] ?? [])[0] ?? null, error: null });
      chain.insert = (row: Record<string, unknown>) => {
        inserts.push({ table, row });
        const err = insertError[table] ?? null;
        const out = { data: err ? null : { id: CID }, error: err };
        return Object.assign(Promise.resolve(out), { select: () => ({ single: async () => out }) });
      };
      return chain;
    },
  };
}
const comp = (over: Record<string, unknown> = {}) => ({
  id: CID, title: "Sprint", measure: "points", prize: "Lunch",
  starts_at: new Date(Date.now() - day).toISOString(), ends_at: new Date(Date.now() + day).toISOString(),
  side_a_name: "Reds", side_b_name: "Blues", side_a: [A], side_b: [B], created_by: "mgr", created_at: new Date().toISOString(), ...over,
});
const pitch = (repId: string, total: number) => ({ repId, score: { base: 45, bonus: 0, violations: 0, total, qualifying: true, notQualifyingReason: null, sectionPoints: { introduction: 0, discovery: 0, consulting: 0, close: 0, transitions: 0, delivery: 0 }, bonusBreakdown: [], violationBreakdown: [] }, elements: [] });
const get = () => GET(new Request("https://x.test/api/coach/remote/competitions") as never);
const post = (body: unknown) => POST(new Request("https://x.test/api/coach/remote/competitions", { method: "POST", body: JSON.stringify(body) }) as never);
const cancel = (id = CID) => CANCEL(new Request(`https://x.test/api/coach/remote/competitions/${id}/cancel`, { method: "POST" }) as never, { params: Promise.resolve({ id }) });
const body = { title: "Sprint", measure: "points", startsAt: "2026-12-14T00:00:00Z", endsAt: "2026-12-21T00:00:00Z", sideA: { name: "Reds", reps: [A] }, sideB: { name: "Blues", reps: [B] } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  asMock(resolveApiAuth).mockResolvedValue({ userId: "rep1", companyId: "co1", isAdmin: false });
  asMock(requireSalesCoachManager).mockResolvedValue(null);
  asMock(readPitchPeriod).mockResolvedValue({ pitches: [pitch(A, 60), pitch(B, 90), pitch("outsider", 500)], skippedPreVerdict: 0, capped: false });
  tables = { remote_competitions: [comp()], remote_competition_cancels: [], profiles: [{ id: A, full_name: "Ann" }, { id: B, full_name: "Bo" }] };
  filters = [];
  inserts = [];
  insertError = {};
  asMock(createAdminClient).mockReturnValue(fakeAdmin());
});

describe("GET — every rep sees live results", () => {
  it("returns the live competition with each side scored from the window's calls, outsiders left out", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const w = await res.json();
    const c = w.competitions[0];
    expect(c.status).toBe("live");
    expect(c.oneOnOne).toBe(true);
    expect([c.results.a.total, c.results.b.total, c.results.leader]).toEqual([60, 90, "b"]);
    expect(w.names[A]).toBe("Ann");
    expect(w.people).toEqual([]);
    expect(c.canCancel).toBe(false);
    const args = asMock(readPitchPeriod).mock.calls[0]![0] as Record<string, unknown>;
    // Every pitch in the window (review 2026-12-20), not the newest 900.
    expect(args).toMatchObject({ companyId: "co1", module: "remote_sales", totalsOnly: true });
    expect(args.limit).toBeUndefined();
    // Only the competitors' calls are read, so another rep's busy week cannot use up the read's bound.
    expect([...(args.repIds as string[])].sort()).toEqual([A, B].sort());
    // The window: from the start to now (the end is still ahead).
    expect(Date.parse(String(args.to))).toBeLessThanOrEqual(Date.now());
  });
  it("pins every read to the caller's company", async () => {
    await get();
    for (const t of ["remote_competitions", "profiles"]) expect(filters).toContainEqual({ table: t, op: "eq", col: "company_id", val: "co1" });
  });
  it("withholds results, and says so, when phone and video scores are managers-only", async () => {
    asMock(companyVisibility).mockResolvedValueOnce({ door: "rep_and_managers", remote: "managers" });
    const c = (await (await get()).json()).competitions[0];
    expect(c.results).toBeNull();
    expect(c.scoresHidden).toBe(true);
    expect(readPitchPeriod).not.toHaveBeenCalled();
  });
  it("an upcoming one has no results and reads no calls", async () => {
    tables.remote_competitions = [comp({ starts_at: new Date(Date.now() + day).toISOString(), ends_at: new Date(Date.now() + 2 * day).toISOString() })];
    const c = (await (await get()).json()).competitions[0];
    expect(c.status).toBe("upcoming");
    expect(c.results).toBeNull();
    expect(readPitchPeriod).not.toHaveBeenCalled();
  });
  it("a cancelled one says cancelled", async () => {
    tables.remote_competition_cancels = [{ competition_id: CID }];
    expect((await (await get()).json()).competitions[0].status).toBe("cancelled");
  });
  it("a failed score read is a 500, not a 0–0", async () => {
    asMock(readPitchPeriod).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(500);
  });
  it("a manager gets the roster, and Cancel only on their own", async () => {
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: "mgr", companyId: "co1" });
    asMock(resolveApiAuth).mockResolvedValue({ userId: "mgr", companyId: "co1", isAdmin: false });
    const w = await (await get()).json();
    expect(w.people.map((p: { id: string }) => p.id)).toEqual([A, B]);
    expect(w.competitions[0].canCancel).toBe(true);
    asMock(resolveApiAuth).mockResolvedValue({ userId: "other-mgr", companyId: "co1", isAdmin: false });
    expect((await (await get()).json()).competitions[0].canCancel).toBe(false);
  });
  it("says the feature is waiting on its migration rather than failing", async () => {
    asMock(createAdminClient).mockReturnValue({ from: () => ({ select: () => ({ eq: () => ({ order: () => ({ order: () => ({ limit: async () => ({ data: null, error: { code: "42P01", message: "x" } }) }) }) }) }) }) });
    const w = await (await get()).json();
    expect(w.notReady).toMatch(/for this account yet/);
  });
  it("refuses an anonymous caller", async () => {
    asMock(resolveApiAuth).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });
});

describe("POST — managers set one up", () => {
  beforeEach(() => asMock(requireSalesCoachManager).mockResolvedValue({ userId: "mgr", companyId: "co1" }));
  it("writes the competition, pinned to the company, and an audit row", async () => {
    const res = await post(body);
    expect(res.status).toBe(201);
    const row = inserts.find((i) => i.table === "remote_competitions")!.row;
    expect(row).toMatchObject({ company_id: "co1", created_by: "mgr", side_a: [A], side_b: [B], measure: "points" });
    expect(asMock(recordAudit).mock.calls[0]![1]).toMatchObject({ action: "competition.create" });
  });
  it("refuses a rep outside the company", async () => {
    tables.profiles = [{ id: A, full_name: "Ann" }];
    expect((await post(body)).status).toBe(400);
    expect(inserts).toEqual([]);
  });
  it("refuses a bad shape with the reason", async () => {
    const res = await post({ ...body, sideB: { name: "Blues", reps: [A] } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/one side only/);
  });
  it("refuses a rep", async () => {
    asMock(requireSalesCoachManager).mockResolvedValue(null);
    expect((await post(body)).status).toBe(403);
    expect(inserts).toEqual([]);
  });
});

describe("cancel — the manager who set it up, or an admin", () => {
  beforeEach(() => {
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: "mgr", companyId: "co1" });
    asMock(resolveApiAuth).mockResolvedValue({ userId: "mgr", companyId: "co1", isAdmin: false });
  });
  it("appends a cancel row and an audit row; the competition is never edited", async () => {
    expect((await cancel()).status).toBe(200);
    expect(inserts).toEqual([{ table: "remote_competition_cancels", row: { competition_id: CID, company_id: "co1", cancelled_by: "mgr" } }]);
    expect(asMock(recordAudit).mock.calls[0]![1]).toMatchObject({ action: "competition.cancel" });
  });
  it("a second cancel is the same answer, with no second audit row", async () => {
    insertError.remote_competition_cancels = { code: "23505", message: "dup" };
    expect((await cancel()).status).toBe(200);
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("another manager may not; an admin may", async () => {
    asMock(requireSalesCoachManager).mockResolvedValue({ userId: "other", companyId: "co1" });
    asMock(resolveApiAuth).mockResolvedValue({ userId: "other", companyId: "co1", isAdmin: false });
    expect((await cancel()).status).toBe(403);
    asMock(resolveApiAuth).mockResolvedValue({ userId: "other", companyId: "co1", isAdmin: true });
    expect((await cancel()).status).toBe(200);
  });
  it("another company's competition is not found", async () => {
    tables.remote_competitions = [];
    expect((await cancel()).status).toBe(404);
  });
  it("a rep may not", async () => {
    asMock(requireSalesCoachManager).mockResolvedValue(null);
    expect((await cancel()).status).toBe(403);
  });
});
