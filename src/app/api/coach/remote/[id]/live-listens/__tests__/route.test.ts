import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/:id/live-listens (review round 64). Rows come through the caller's own client (RLS decides
 * whose listening they see), pinned to the call's company and id; names only for those rows, in that company; a failed
 * read is a 503, never an empty list.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null, noteRateLimitHit: () => {} }));
const auth = vi.hoisted(() => ({ ctx: { userId: "rep1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
const h = vi.hoisted(() => ({
  rows: [] as unknown[] | null,
  rowsErr: null as null | { message: string },
  people: [] as unknown[],
  peopleErr: null as null | { message: string },
  calls: [] as Array<[string, string, unknown[]]>,
}));
function chain(table: string, who: string, result: () => { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) {
    q[m] = (...a: unknown[]) => {
      h.calls.push([`${who}:${table}`, m, a]);
      return q;
    };
  }
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return q;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ tag: "caller", from: (t: string) => chain(t, "caller", () => ({ data: h.rows, error: h.rowsErr })) }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (t: string) => chain(t, "admin", () => ({ data: h.people, error: h.peopleErr })) }),
}));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));

import { getSession } from "@/lib/data/salesCoach";
import { GET } from "../route";

const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const call = () => {
  const r = new Request("http://t/api/coach/remote/s1/live-listens") as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return GET(r as never, { params: Promise.resolve({ id: "s1" }) });
};

beforeEach(() => {
  auth.ctx = { userId: "rep1", companyId: "co1" };
  h.rows = [];
  h.rowsErr = null;
  h.people = [];
  h.peopleErr = null;
  h.calls = [];
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1" });
});

describe("who listened live", () => {
  it("reads through the caller's client, pinned to the call, and names each listener", async () => {
    h.rows = [
      { id: 1, listener_id: "mgr1", started_at: "2026-12-26T10:02:00Z" },
      { id: 2, listener_id: null, started_at: "2026-12-26T10:05:00Z" },
    ];
    h.people = [{ id: "mgr1", full_name: "Dana Reyes" }];
    const r = await call();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      listens: [
        { at: "2026-12-26T10:02:00Z", you: false, name: "Dana Reyes" },
        { at: "2026-12-26T10:05:00Z", you: false, name: "A former teammate" },
      ],
    });
    const caller = h.calls.filter((c) => c[0] === "caller:live_listens");
    expect(caller).toContainEqual(["caller:live_listens", "eq", ["company_id", "coS"]]);
    expect(caller).toContainEqual(["caller:live_listens", "eq", ["session_id", "s1"]]);
    expect(caller.filter((c) => c[1] === "order").at(-1)?.[2][0]).toBe("id");
    const names = h.calls.filter((c) => c[0] === "admin:profiles");
    expect(names).toContainEqual(["admin:profiles", "eq", ["company_id", "coS"]]);
    expect(names).toContainEqual(["admin:profiles", "in", ["id", ["mgr1"]]]);
  });
  it("the caller's own listening is marked as theirs", async () => {
    auth.ctx = { userId: "mgr1", companyId: "co1" };
    h.rows = [{ id: 1, listener_id: "mgr1", started_at: "2026-12-26T10:02:00Z" }];
    h.people = [{ id: "mgr1", full_name: "Dana Reyes" }];
    expect(((await (await call()).json()) as { listens: Array<{ you: boolean }> }).listens[0]?.you).toBe(true);
  });
  it("no listening is an empty list, and no names are read", async () => {
    const r = await call();
    expect(await r.json()).toEqual({ listens: [] });
    expect(h.calls.some((c) => c[0] === "admin:profiles")).toBe(false);
  });
  it("a failed read of the listening or the names is a 503, never an empty list", async () => {
    h.rowsErr = { message: "x" };
    expect((await call()).status).toBe(503);
    h.rowsErr = null;
    h.rows = [{ id: 1, listener_id: "mgr1", started_at: "2026-12-26T10:02:00Z" }];
    h.peopleErr = { message: "x" };
    expect((await call()).status).toBe(503);
  });
  it("a call the caller can't open, or a door call, is a 404 with nothing read", async () => {
    mock(getSession).mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "door", status: "ended", agentId: "rep1" });
    expect((await call()).status).toBe(404);
    expect(h.calls).toEqual([]);
  });
});
