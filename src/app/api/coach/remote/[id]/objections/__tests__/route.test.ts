import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const st = vi.hoisted(() => ({ reads: [] as unknown[], objections: [] as unknown[], segs: [] as unknown[], readsError: null as unknown, filters: [] as string[] }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit"]) q[m] = () => q;
      for (const m of ["eq", "in"]) q[m] = (k: string) => (st.filters.push(`${table}.${k}`), q);
      q.maybeSingle = async () => ({ data: { started_at: "2026-12-01T10:00:00Z", audio_started_at: "2026-12-01T10:00:02Z" }, error: null });
      q.then = (res: (v: unknown) => unknown) =>
        res(
          table === "call_objection_reads" ? { data: st.reads, error: st.readsError }
          : table === "call_objections" ? { data: st.objections, error: null }
          : { data: st.segs, error: null },
        );
      return q;
    },
  }),
}));
import { getSession } from "@/lib/data/salesCoach";
import { GET } from "../route";

const call = () => GET(new Request("http://x") as never, { params: Promise.resolve({ id: "s1" }) });
const O = (o: object) => ({ session_id: "s1", rep_id: "r1", transcript_version: 2, category: "price", seq: 5, handled: false, ...o });
beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue({ id: "s1" } as never);
  st.reads = [{ session_id: "s1", transcript_version: 1, status: "read" }, { session_id: "s1", transcript_version: 2, status: "read" }];
  st.objections = [O({}), O({}), O({ category: "timing", seq: 9, handled: true }), O({ transcript_version: 1, seq: 1 })];
  st.segs = [{ seq: 5, spoken_at: "2026-12-01T10:01:07Z" }];
  st.readsError = null;
  st.filters = [];
});

describe("GET /api/coach/remote/:id/objections (C-CI-100)", () => {
  it("a call the caller can't open is not found, and nothing else is read", async () => {
    vi.mocked(getSession).mockResolvedValue(null as never);
    expect((await call()).status).toBe(404);
    expect(st.filters).toEqual([]);
  });
  it("the newest read's rows, once each, in order, timed from the recording's start", async () => {
    expect(await (await call()).json()).toEqual({
      state: "read",
      items: [
        { type: "price", label: expect.any(String), handled: false, atMs: 65_000 },
        { type: "timing", label: expect.any(String), handled: true, atMs: null },
      ],
    });
  });
  it("not read yet, or read as unusable, says so with no rows", async () => {
    st.reads = [];
    expect(await (await call()).json()).toEqual({ state: "not_read", items: [] });
    st.reads = [{ session_id: "s1", transcript_version: 2, status: "unusable" }];
    expect(await (await call()).json()).toEqual({ state: "unusable", items: [] });
  });
  it("a failed read is a 500, never an empty list", async () => {
    st.readsError = { message: "boom", code: "XX" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call()).status).toBe(500);
  });
});
