import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/course-assignments/listen (RSS Phase 24; 0428): only the rep it was given to starts a
 * must-listen lesson, only one in the course's current version that is must-listen, and only when the library lets them
 * play the item; each start is appended with the length to hear.
 */
const st = vi.hoisted(() => ({
  who: { userId: "rep1", companyId: "co1" },
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  inserts: [] as Array<[string, unknown]>,
  item: { ok: true, audioUrl: "https://a/x.webm", startMs: 5000, endMs: 65000, needMs: 60000 } as Record<string, unknown>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.who) }));
vi.mock("@/lib/coach/remote/lessonListenServer", () => ({ openListenItem: vi.fn(async () => st.item) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.eq = (k: string, v: unknown) => (filters.push((r) => r[k] === v), q);
      const rows = () => (st.tables[t] ?? []).filter((r) => filters.every((f) => f(r)));
      q.range = async (from: number) => ({ data: from > 0 ? [] : rows(), error: null });
      q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
      q.insert = (v: unknown) => {
        st.inserts.push([t, v]);
        return { select: () => ({ maybeSingle: async () => ({ data: { created_at: "2026-12-05T12:00:00Z" }, error: null }) }) };
      };
      return q;
    },
  }),
}));

import { POST } from "../route";
import { openListenItem } from "@/lib/coach/remote/lessonListenServer";
const post = (body: unknown) => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify(body) }) as never);
const S = (v: number, uid: string, extra: Record<string, unknown> = {}) => ({ company_id: "co1", course_id: "k1", version: v, position: 1, step_uid: uid, title: uid, body: "b", kind: "lesson", id: v, ...extra });

beforeEach(() => {
  st.who = { userId: "rep1", companyId: "co1" };
  st.inserts = [];
  st.item = { ok: true, audioUrl: "https://a/x.webm", startMs: 5000, endMs: 65000, needMs: 60000 };
  vi.mocked(openListenItem).mockClear();
  st.tables = {
    training_course_assignments: [
      { id: "a1", company_id: "co1", course_id: "k1", rep_id: "rep1" },
      { id: "a2", company_id: "co1", course_id: "k1", rep_id: "rep9" },
    ],
    training_course_steps: [S(1, "old", { library_item_id: "li0", must_watch: true }), S(2, "m1", { library_item_id: "li1", must_watch: true }), { ...S(2, "p1"), position: 2, id: 3 }],
  };
});

describe("must-listen start", () => {
  it("the rep starts their current must-listen lesson: the start is appended with its length; the audio comes back", async () => {
    const r = await post({ assignmentId: "a1", stepUid: "m1" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ audioUrl: "https://a/x.webm", startMs: 5000, endMs: 65000, needMs: 60000, startedAt: "2026-12-05T12:00:00Z" });
    expect(st.inserts).toEqual([["training_lesson_listens", { company_id: "co1", assignment_id: "a1", step_uid: "m1", rep_id: "rep1", need_ms: 60000 }]]);
    expect(vi.mocked(openListenItem).mock.calls[0]![0]).toMatchObject({ itemId: "li1", userId: "rep1", companyId: "co1" });
  });
  it("refused: someone else's course, a lesson no longer current, or one that isn't must-listen — nothing appended", async () => {
    expect((await post({ assignmentId: "a2", stepUid: "m1" })).status).toBe(404);
    const old = await post({ assignmentId: "a1", stepUid: "old" });
    expect(old.status).toBe(409);
    expect((await old.json()).error).toBe("That lesson isn't in this course any more. Check the course's current lessons.");
    expect((await post({ assignmentId: "a1", stepUid: "p1" })).status).toBe(400);
    expect((await post({ assignmentId: "a1" })).status).toBe(400);
    expect(st.inserts).toHaveLength(0);
    expect(openListenItem).not.toHaveBeenCalled();
  });
  it("refused when the library won't play the item to this rep — its reason, its status, nothing appended", async () => {
    st.item = { ok: false, status: 404, error: "This lesson's recording isn't available to you any more. Ask your manager." };
    const r = await post({ assignmentId: "a1", stepUid: "m1" });
    expect(r.status).toBe(404);
    expect((await r.json()).error).toMatch(/isn't available/);
    expect(st.inserts).toHaveLength(0);
  });
});
