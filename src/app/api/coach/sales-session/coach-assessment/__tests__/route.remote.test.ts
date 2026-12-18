import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/coach-assessment?module=remote_sales — the coaching notes on Remote Sales → Calls
 * (founder's Coaching mode edits, 2026-12-18). The rep here has a door dissect, a door pitch analysis and a phone-call
 * dissect. The remote board must show only the phone call's notes; the door board keeps all three.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: vi.fn(() => null) }));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids) }));
const hidden = vi.hoisted(() => ({ ids: new Set<string>(), viewer: "" }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenFrom: vi.fn(async (_a: unknown, _ids: string[], viewer: string) => {
    hidden.viewer = viewer;
    return hidden.ids;
  }),
  reviewedHiddenSubjects: vi.fn(async (_a: unknown, _co: string, viewer: string) => {
    hidden.viewer = viewer;
    return [...hidden.ids].map((id) => `sales_session:${id}`);
  }),
}));
vi.mock("@/lib/data/doorlog", () => ({ getAllTimeKpi: vi.fn(async () => ({ doorsKnocked: 9, presentations: 3, sold: 1 })) }));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const REP = "rep-1";
const PHONE = "call-phone";
const DOOR = "call-door";
const dissect = (subject: string, point: string, at: string) => ({
  subject,
  created_at: at,
  payload: { strengths: [{ point }], growth_areas: [{ opportunity: `${point} next` }] },
});
const EVENTS = [
  dissect(`sales_session:${PHONE}`, "Phone opener", "2026-12-17T10:00:00Z"),
  dissect(`sales_session:${DOOR}`, "Door opener", "2026-12-17T11:00:00Z"),
];
const SESSIONS = [
  { id: PHONE, context: "phone" },
  { id: DOOR, context: "in_person" },
];

/** A table-aware double: it applies .eq/.in on the rows it holds, so the route's filters decide what comes back. */
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: (table: string) => {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let head = false;
      const rows = (): Record<string, unknown>[] => {
        const base: Record<string, unknown>[] =
          table === "profiles"
            ? [{ id: REP, full_name: "Rep One", role: "Member" }]
            : table === "coaching_sessions"
              ? SESSIONS.map((s) => ({ ...s, session_kind: "sales", agent_id: REP, company_id: "co1" }))
              : table === "events"
                ? EVENTS.map((e) => ({ ...e, kind: "coach.dissect_generated", actor: REP }))
                : table === "pitch_analyses"
                  ? [{ strengths: ["Door pitch strength"], improvements: ["Door pitch fix"], created_at: "2026-12-17T12:00:00Z", rep_id: REP, company_id: "co1" }]
                  : [];
        return base.filter((r) => filters.every((f) => f(r)));
      };
      const chain: Record<string, unknown> = {};
      chain.select = (_c: string, o?: { head?: boolean }) => {
        head = !!o?.head;
        return chain;
      };
      chain.eq = (col: string, val: unknown) => {
        if (!(table === "events" && col === "company_id")) filters.push((r) => !(col in r) || r[col] === val);
        return chain;
      };
      chain.in = (col: string, vals: unknown[]) => {
        filters.push((r) => !(col in r) || vals.includes(r[col]));
        return chain;
      };
      chain.not = (col: string, op: string, list: string) => {
        if (op === "in") {
          const vals = list.replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, ""));
          filters.push((r) => !(col in r) || !vals.includes(String(r[col])));
        }
        return chain;
      };
      chain.is = () => chain;
      chain.order = () => chain;
      chain.limit = () => chain;
      chain.range = (from: number) => chain.then && Promise.resolve(from > 0 ? { data: [], error: null } : { data: rows(), error: null });
      chain.then = (resolve: (v: unknown) => unknown) =>
        resolve(head ? { count: rows().length, data: null, error: null } : { data: rows(), error: null });
      return chain;
    },
  });

const asManager = () =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "mgr" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { role: "admin", company_id: "co1", sales_coach_role: null, status: "active" }, error: null }) }),
      }),
    }),
  });

const call = (query: string) =>
  GET({ nextUrl: new URL(`https://x.test/api/coach/sales-session/coach-assessment${query}`) } as unknown as Parameters<typeof GET>[0]);

beforeEach(() => {
  vi.clearAllMocks();
  hidden.ids = new Set();
  hidden.viewer = "";
  mockAdmin();
  asManager();
});

describe("coach-assessment notes by module", () => {
  it("the remote board shows only the phone call's coaching, with no door pitch or door activity", async () => {
    const body = await (await call("?module=remote_sales")).json();
    const rep = body.team[0];
    expect(rep.strengths).toEqual(["Phone opener"]);
    expect(rep.growthAreas).toEqual(["Phone opener next"]);
    expect(rep.dissectCount).toBe(1);
    expect(rep.pitchCount).toBe(0);
    expect(rep.doorKpi).toBeNull();
  });

  it("a phone call hidden from the manager brings no notes, judged for that manager", async () => {
    hidden.ids = new Set([PHONE]);
    const body = await (await call("?module=remote_sales")).json();
    expect(hidden.viewer).toBe("mgr");
    expect(body.team[0].strengths).toEqual([]);
    expect(body.team[0].dissectCount).toBe(0);
  });

  it("on the door board too, a call hidden from the manager brings no notes", async () => {
    hidden.ids = new Set([DOOR]);
    const body = await (await call("")).json();
    expect(hidden.viewer).toBe("mgr");
    expect(body.team[0].strengths).not.toContain("Door opener");
    expect(body.team[0].strengths).toContain("Phone opener");
    expect(body.team[0].dissectCount).toBe(1);
  });

  it("the door board still reads every review and the door pitch", async () => {
    const body = await (await call("")).json();
    const rep = body.team[0];
    expect(rep.strengths).toEqual(expect.arrayContaining(["Phone opener", "Door opener", "Door pitch strength"]));
    expect(rep.dissectCount).toBe(2);
    expect(rep.pitchCount).toBe(1);
    expect(rep.doorKpi).toEqual({ doorsKnocked: 9, presentations: 3, sold: 1 });
  });
});
