import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/:id/follow-through (RSS Phase 6). Pins §3.3: the AI's outcome is withheld ("after-yours")
 *  until the rep has recorded their own; callbacks carry the task they became. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ runFollowThrough: vi.fn(async () => null) }));
const st = vi.hoisted(() => ({ linksFail: false, noRow: false }));
const ROW = {
  id: "ft1", suggested_outcome: "follow_up", outcome_why: "Asked for a callback.", outcome_seq: 2, transcript_version: 1,
  callbacks: [{ what: "Call back", due: "2026-11-26", quote: "call me Thursday", seq: 2, atMs: 65000 }],
};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: st.noRow ? null : ROW, error: null });
      b.then = (res: (v: unknown) => unknown) =>
        res(t === "callback_tasks" && st.linksFail ? { data: null, error: { message: "down" } } : { data: t === "callback_tasks" ? [{ item_index: 0, task_id: "t9" }] : [], error: null });
      return b;
    },
  }),
}));

import { getSession } from "@/lib/data/salesCoach";
import { GET, POST } from "../route";
import { runFollowThrough } from "@/lib/coach/remote/followThrough";
const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const get = async () => (await GET(new Request("http://t/x") as never, { params: Promise.resolve({ id: "s1" }) })).json();

beforeEach(() => {
  st.linksFail = false;
  st.noRow = false;
  mock(runFollowThrough).mockReset();
  mock(runFollowThrough).mockResolvedValue(null);
  mock(getSession).mockResolvedValue({ id: "s1", context: "phone", outcome: null });
});

describe("GET follow-through", () => {
  it("withholds the AI's outcome until the rep records theirs", async () => {
    const body = await get();
    expect(body.read.suggested).toBe("after-yours");
    expect(JSON.stringify(body)).not.toContain("follow_up");
    expect(body.read.callbacks[0]).toMatchObject({ what: "Call back", taskId: "t9" });
  });
  it("shows it beside the rep's once recorded", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", context: "phone", outcome: "sold" });
    const body = await get();
    expect(body.read).toMatchObject({ repOutcome: "sold", suggested: { outcome: "follow_up", why: "Asked for a callback.", seq: 2 } });
  });
  it("door calls have no follow-through panel", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", context: "in_person", outcome: null });
    expect(await get()).toMatchObject({ remote: false, read: null });
  });
});

describe("GET follow-through — a failed task-link read (review 2026-12-14)", () => {
  it("fails, never shows callbacks as having no task (which invites a duplicate)", async () => {
    st.linksFail = true;
    await expect(GET(new Request("http://t/x") as never, { params: Promise.resolve({ id: "s1" }) })).rejects.toThrow(/read failed/);
  });
});

// Sweep 2026-12-26: another run reading this call (a second press, or the server's own post-call run) is a 409 busy
// answer, so the panel holds Read this call and reads back; never "couldn't read this call, try again".
describe("POST follow-through while another run reads the call", () => {
  const post = () => POST(new Request("http://t/x", { method: "POST" }) as never, { params: Promise.resolve({ id: "s1" }) });
  it("another run holds the read and nothing is stored yet: 409 building", async () => {
    st.noRow = true;
    mock(runFollowThrough).mockImplementation(async (_id: string, _c: unknown, opts?: { onBusy?: () => void }) => { opts?.onBusy?.(); return null; });
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ building: true });
  });
  it("a read that failed with nobody else reading is still the 502 sentence", async () => {
    st.noRow = true;
    const res = await post();
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/couldn't read this call/);
  });
  it("the other run finished first: its stored read is returned", async () => {
    mock(runFollowThrough).mockImplementation(async (_id: string, _c: unknown, opts?: { onBusy?: () => void }) => { opts?.onBusy?.(); return null; });
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).read.id).toBe("ft1");
  });
});
