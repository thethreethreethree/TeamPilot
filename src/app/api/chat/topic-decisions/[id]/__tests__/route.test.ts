import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  participant: { user_id: "u1", left_at: null } as unknown,
  updates: [] as unknown[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => {
      if (t === "chat_topic_decisions") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: st.row, error: null }) }) }),
          update: (patch: Record<string, unknown>) => {
            st.updates.push(patch);
            return { eq: () => ({ select: () => ({ single: async () => ({ data: { ...st.row, ...patch }, error: null }) }) }) };
          },
        };
      }
      if (t === "chat_participants") {
        const c = { eq: () => c, maybeSingle: async () => ({ data: st.participant, error: null }) };
        return { select: () => c };
      }
      return { insert: () => Promise.resolve({ error: null }), select: () => ({ in: () => ({ is: async () => ({ data: [], error: null }) }) }) };
    },
  }),
}));

import { PATCH } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({ id: ID }) };
const req = (b: unknown) => new NextRequest("http://x", { method: "PATCH", body: JSON.stringify(b) });
const base = { id: ID, company_id: "co", topic_id: "t1", situation: "Late deliveries", user_diagnosis: "Vendor lead time", user_proposal: "Second vendor", chosen_path: null };

beforeEach(() => { st.updates = []; st.participant = { user_id: "u1", left_at: null }; vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("PATCH topic decision — the read is locked once the System responds (§3.3)", () => {
  it("before a System response, the diagnosis can still change", async () => {
    st.row = { ...base, phase: "elicit", system_response: null };
    expect((await PATCH(req({ userDiagnosis: "Planning gap" }), ctx)).status).toBe(200);
    expect(st.updates).toEqual([{ user_diagnosis: "Planning gap" }]);
  });

  it("after a System response, changing the diagnosis, proposal or situation is refused and nothing is written", async () => {
    st.row = { ...base, phase: "respond", system_response: { engagement: "x" } };
    for (const b of [{ userDiagnosis: "What the System said" }, { userProposal: "Their idea" }, { situation: "Reworded" }]) {
      const res = await PATCH(req(b), ctx);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/locked once the System has responded/);
    }
    expect(st.updates).toEqual([]);
  });

  it("after a System response, stepping back to rewrite the read is refused", async () => {
    st.row = { ...base, phase: "respond", system_response: { engagement: "x" } };
    expect((await PATCH(req({ phase: "elicit" }), ctx)).status).toBe(409);
    expect(st.updates).toEqual([]);
  });

  it("an autosave that repeats the same text, and moving on to Decide, still pass", async () => {
    st.row = { ...base, phase: "respond", system_response: { engagement: "x" } };
    expect((await PATCH(req({ userDiagnosis: "Vendor lead time", userProposal: "Second vendor" }), ctx)).status).toBe(200);
    expect((await PATCH(req({ phase: "decide" }), ctx)).status).toBe(200);
  });

  it("someone who is not in the topic changes nothing", async () => {
    st.row = { ...base, phase: "elicit", system_response: null };
    st.participant = null;
    expect((await PATCH(req({ userDiagnosis: "x" }), ctx)).status).toBe(403);
    expect(st.updates).toEqual([]);
  });
});
