import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Supervisor round 73: a dispute on an erased call can never be answered (0618 refuses a note on an erased call's
 * pitch), so it sat open in the manager's queue and the week's count for good. The queue leaves it out; a failed
 * erased check fails the read rather than showing a queue that may hold unanswerable cards.
 */
const st = vi.hoisted(() => ({ erased: [] as string[], erasedError: false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "pitch_scores") {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.in = async (_c: string, ids: string[]) => ({
          data: ids.map((id) => ({ id, rep_id: "rep1", session_id: id === "p1" ? "s1" : "s2" })),
          error: null,
        });
        return q;
      }
      if (table === "coaching_sessions") {
        return {
          select: () => ({
            in: async (_c: string, ids: string[]) =>
              st.erasedError
                ? { data: null, error: { message: "down" } }
                : { data: ids.map((id) => ({ id, erased_at: st.erased.includes(id) ? "2027-01-02T01:00:00Z" : null })), error: null },
          }),
        };
      }
      // events: two disputes, no answers.
      const f: { kind?: string } = {};
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = (col: string, val: string) => {
        if (col === "kind") f.kind = val;
        return chain;
      };
      chain.in = () => chain;
      chain.order = () => chain;
      chain.limit = async () => ({
        data:
          f.kind === "coach.pitch_score_disputed"
            ? ["p1", "p2"].map((p, i) => ({
                id: `e${i}`,
                actor: "rep1",
                kind: "coach.pitch_score_disputed",
                subject: `pitch:${p}`,
                created_at: `2027-01-0${i + 1}T00:00:00Z`,
                payload: { pitch_id: p, rep_id: "rep1", note: "" },
              }))
            : [],
        error: null,
      });
      return chain;
    },
  }),
}));
import { readDisputes } from "../readDisputes";
beforeEach(() => {
  st.erased = [];
  st.erasedError = false;
});

describe("supervisor round 73: the dispute queue and erased calls", () => {
  it("leaves a dispute on an erased call out of the queue", async () => {
    st.erased = ["s1"];
    const rows = await readDisputes({ companyId: "co1" });
    expect(rows?.map((r) => r.pitchId)).toEqual(["p2"]);
  });
  it("keeps every dispute when no call is erased", async () => {
    const rows = await readDisputes({ companyId: "co1" });
    expect(rows?.map((r) => r.pitchId).sort()).toEqual(["p1", "p2"]);
  });
  it("fails the read when the erased check fails", async () => {
    st.erasedError = true;
    expect(await readDisputes({ companyId: "co1" })).toBeNull();
  });
});
