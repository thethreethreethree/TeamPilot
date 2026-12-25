import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Record a time-off request + decision. Pins: manager-only; a request always records TIMEOFF_REQUESTED,
 * and an approve/deny appends the matching decision event (append-only, a correction is a new event).
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { POST, GET } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const U = "11111111-1111-4111-8111-111111111111";
function req(body: unknown): Parameters<typeof POST>[0] {
  return { json: async () => body, headers: new Headers() } as unknown as Parameters<typeof POST>[0];
}

let rpcTypes: string[] = [];
let rpcIds: unknown[] = [];
let priorRequests: { payload: Record<string, unknown> }[] = [];
let priorFilters: unknown[][] = [];
let priorFails = false;
// Review round 44: the decisions already on record for a named request (newest first), and whether that read fails.
let priorDecisions: { type: string }[] = [];
let decisionFails = false;
let decisionOrder: unknown[] = [];
function fakeSb() {
  const mk = () => {
    let decisions = false;
    const q = {
      select: () => q,
      eq: (...a: unknown[]) => { priorFilters.push(a); return q; },
      in: (c: string, v: unknown) => { if (c === "type") decisions = true; priorFilters.push([c, v]); return q; },
      order: (...a: unknown[]) => { if (decisions) decisionOrder.push(a); return q; },
      limit: async () =>
        decisions
          ? decisionFails ? { data: null, error: { message: "down" } } : { data: priorDecisions, error: null }
          : priorFails ? { data: null, error: { message: "down" } } : { data: priorRequests, error: null },
    };
    return q;
  };
  return {
    rpc: async (_fn: string, args: { p_type: string; p_payload: { timeOffId?: unknown } }) => { rpcTypes.push(args.p_type); rpcIds.push(args.p_payload.timeOffId); return { error: null }; },
    from: () => mk(),
  };
}

beforeEach(() => {
  rpcTypes = [];
  rpcIds = [];
  priorRequests = [];
  priorFilters = [];
  priorFails = false;
  priorDecisions = [];
  decisionFails = false;
  decisionOrder = [];
  asMock(createClient).mockResolvedValue(fakeSb());
});

describe("POST /api/schedule/timeoff", () => {
  const base = { employeeId: U, type: "vacation", start: "2026-08-21", end: "2026-08-21" };

  it("records a pending request (TIMEOFF_REQUESTED only)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    const res = await POST(req({ ...base, decision: "request" }));
    expect(res.status).toBe(201);
    expect((await res.json()).status).toBe("requested");
    expect(rpcTypes).toEqual(["TIMEOFF_REQUESTED"]);
  });

  it("approve records REQUESTED then APPROVED", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    const res = await POST(req({ ...base, decision: "approve" }));
    expect((await res.json()).status).toBe("approved");
    expect(rpcTypes).toEqual(["TIMEOFF_REQUESTED", "TIMEOFF_APPROVED"]);
  });

  it("deny records REQUESTED then DENIED", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    await POST(req({ ...base, decision: "deny" }));
    expect(rpcTypes).toEqual(["TIMEOFF_REQUESTED", "TIMEOFF_DENIED"]);
  });

  it("a range that ends before it starts, or a day that does not exist, is refused and nothing is recorded", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    const reversed = await POST(req({ ...base, start: "2026-08-22", end: "2026-08-21", decision: "approve" }));
    expect(reversed.status).toBe(400);
    expect((await reversed.json()).error).toMatch(/last day off can't be before the first/);
    expect((await POST(req({ ...base, start: "2026-02-30", end: "2026-03-02" }))).status).toBe(400);
    expect(rpcTypes).toEqual([]);
  });

  // A request the page named before sending (sweep 2026-12-25): sent again after a lost answer, it is not filed twice.
  const NAMED = "22222222-2222-4222-8222-222222222222";
  it("a named request is recorded under the page's name", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    const res = await POST(req({ ...base, decision: "approve", timeOffId: NAMED }));
    expect(res.status).toBe(201);
    expect((await res.json()).timeOffId).toBe(NAMED);
    expect(rpcTypes).toEqual(["TIMEOFF_REQUESTED", "TIMEOFF_APPROVED"]);
    expect(rpcIds).toEqual([NAMED, NAMED]);
    expect(priorFilters).toContainEqual(["payload->>timeOffId", NAMED]);
    expect(priorFilters).toContainEqual(["company_id", "c1"]);
  });

  it("a named request already on record is not filed again: only the decision is appended", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorRequests = [{ payload: { timeOffId: NAMED, ...base } }];
    const res = await POST(req({ ...base, decision: "deny", timeOffId: NAMED }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ timeOffId: NAMED, status: "denied" });
    expect(rpcTypes).toEqual(["TIMEOFF_DENIED"]);
  });

  // Review round 44: a press sent again after its decision went through records nothing new, and never flips it.
  it("the same decision already on record is not recorded again, and answers as already recorded", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorRequests = [{ payload: { timeOffId: NAMED, ...base } }];
    priorDecisions = [{ type: "TIMEOFF_APPROVED" }];
    const res = await POST(req({ ...base, decision: "approve", timeOffId: NAMED }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ timeOffId: NAMED, status: "approved", alreadyRecorded: true });
    expect(rpcTypes).toEqual([]);
    expect(priorFilters).toContainEqual(["type", ["TIMEOFF_APPROVED", "TIMEOFF_DENIED"]]);
    // The newest decision is the one on record.
    expect(decisionOrder).toContainEqual(["seq", { ascending: false }]);
  });

  it("a different decision than the one on record is refused with a sentence naming it, and nothing is recorded", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorRequests = [{ payload: { timeOffId: NAMED, ...base } }];
    priorDecisions = [{ type: "TIMEOFF_APPROVED" }];
    const res = await POST(req({ ...base, decision: "deny", timeOffId: NAMED }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This time off was already approved, so it was not denied. Nothing new was recorded.", decided: "approved", timeOffId: NAMED });
    expect(rpcTypes).toEqual([]);
    priorDecisions = [{ type: "TIMEOFF_DENIED" }];
    const back = await POST(req({ ...base, decision: "approve", timeOffId: NAMED }));
    expect(back.status).toBe(409);
    expect((await back.json()).error).toBe("This time off was already denied, so it was not approved. Nothing new was recorded.");
    expect(rpcTypes).toEqual([]);
  });

  it("a request sent again with no decision answers with the decision on record and records nothing", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorRequests = [{ payload: { timeOffId: NAMED, ...base } }];
    priorDecisions = [{ type: "TIMEOFF_DENIED" }];
    const res = await POST(req({ ...base, decision: "request", timeOffId: NAMED }));
    expect(res.status).toBe(201);
    expect((await res.json()).status).toBe("denied");
    expect(rpcTypes).toEqual([]);
  });

  it("a decision on record that could not be read records nothing", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorRequests = [{ payload: { timeOffId: NAMED, ...base } }];
    decisionFails = true;
    const res = await POST(req({ ...base, decision: "deny", timeOffId: NAMED }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Couldn't record the decision.");
    expect(rpcTypes).toEqual([]);
  });

  it("a name already used for other dates is refused and nothing is recorded", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorRequests = [{ payload: { timeOffId: NAMED, ...base, end: "2026-08-22" } }];
    const res = await POST(req({ ...base, decision: "approve", timeOffId: NAMED }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("That request was already recorded for another person or other dates, so nothing was recorded.");
    expect(rpcTypes).toEqual([]);
  });

  it("a named request whose check could not be read records nothing", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    priorFails = true;
    const res = await POST(req({ ...base, decision: "approve", timeOffId: NAMED }));
    expect(res.status).toBe(500);
    expect(rpcTypes).toEqual([]);
  });

  it("an unnamed request does not read the log first", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    await POST(req({ ...base, decision: "approve" }));
    expect(priorFilters).toEqual([]);
    expect(rpcIds[0]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("non-manager 403; unauthenticated 401", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u2", companyId: "c1", role: "Member", isAdmin: false });
    expect((await POST(req(base))).status).toBe(403);
    asMock(getCurrentAuthContext).mockResolvedValue(null);
    expect((await POST(req(base))).status).toBe(401);
  });
});

describe("GET /api/schedule/timeoff (the list)", () => {
  const evRow = (seq: number, type: string, payload: Record<string, unknown>) =>
    ({ id: `e${seq}`, company_id: "c1", type, actor_id: null, payload, occurred_at: "2026-08-19T00:00:00Z", seq });
  function readSb(events: unknown[], employees: unknown[]) {
    return {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            order: () => ({ range: async () => ({ data: table === "schedule_event" ? events : employees, error: null }), order: () => ({ range: async () => ({ data: table === "schedule_event" ? events : employees, error: null }) }) }),
            maybeSingle: async () => ({ data: null, error: null }), // companies settings read → defaults
          }),
        }),
      }),
    };
  }

  it("GET answers 403 for a non-manager, not an empty list (RLS lets only managers read it)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u2", companyId: "c1", role: "Member", isAdmin: false });
    const res = await GET({ headers: new Headers() } as unknown as Parameters<typeof GET>[0]);
    expect(res.status).toBe(403);
  });

  it("returns the derived time off with the staff member's name", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
    asMock(createClient).mockResolvedValue(readSb(
      [
        // far-future dates so the GET's "current/upcoming" filter (end >= today) keeps them on any run date.
        evRow(1, "TIMEOFF_REQUESTED", { timeOffId: U, employeeId: "emp1", type: "vacation", start: "2099-08-21", end: "2099-08-22" }),
        evRow(2, "TIMEOFF_APPROVED", { timeOffId: U }),
      ],
      [{ id: "emp1", company_id: "c1", name: "Alex", role: null, employment_type: null, skills: [], certifications: [], max_hours_week: null, min_hours_week: null, status: "active" }],
    ));
    const res = await GET({} as Parameters<typeof GET>[0]);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.timeOff).toHaveLength(1);
    expect(j.timeOff[0]).toMatchObject({ employeeName: "Alex", type: "vacation", status: "approved" });
    // The company's day the list was filtered by, so the page judges "already ended" by it (cross-exam round 39, D5).
    expect(j.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("401 unauthenticated", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(null);
    expect((await GET({} as Parameters<typeof GET>[0])).status).toBe(401);
  });
});
