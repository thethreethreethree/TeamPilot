import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));
const st: { inCompany: string[]; eqs: Array<[string, unknown]>; profErr: boolean; authErr: boolean; authThrow: boolean; asked: string[]; inCalls: string[][] } = { inCompany: [], eqs: [], profErr: false, authErr: false, authThrow: false, asked: [], inCalls: [] };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([c, v]), q);
      q.in = async (_c: string, ids: string[]) => (st.inCalls.push(ids), st.profErr ? { data: null, error: { message: "x" } } : { data: st.inCompany.filter((id) => ids.includes(id)).map((id) => ({ id })), error: null });
      return q;
    },
    auth: { admin: { getUserById: async (id: string) => { if (st.authThrow) throw new Error("network"); return (st.asked.push(id), st.authErr ? { data: null, error: { message: "x" } } : { data: { user: { email: `${id}@example.com` } }, error: null }); } } },
  }),
}));
import { managerEmails } from "../managerEmail";

beforeEach(() => Object.assign(st, { inCompany: [], eqs: [], profErr: false, authErr: false, authThrow: false, asked: [], inCalls: [] }));

describe("managerEmails (F24.3)", () => {
  it("allowed: looks up only managers in the caller's company", async () => {
    st.inCompany = ["m1"];
    const out = await managerEmails("co1", ["m1", "other-co"]);
    expect(st.eqs).toContainEqual(["company_id", "co1"]);
    expect(st.asked).toEqual(["m1"]);
    expect(out).toEqual(new Map([["m1", "m1@example.com"]]));
  });
  it("refused: a failed read is 'failed', never an empty map", async () => {
    st.profErr = true;
    expect(await managerEmails("co1", ["m1"])).toBe("failed");
    st.profErr = false; st.inCompany = ["m1"]; st.authErr = true;
    expect(await managerEmails("co1", ["m1"])).toBe("failed");
  });
  it("refused: a thrown read is 'failed', not an exception that fails the Engage list", async () => {
    st.inCompany = ["m1"]; st.authThrow = true;
    expect(await managerEmails("co1", ["m1"])).toBe("failed");
  });
  it("allowed: a manager past the first 200 is still looked up", async () => {
    const ids = Array.from({ length: 205 }, (_, i) => `m${i}`);
    st.inCompany = ["m204"];
    const out = await managerEmails("co1", ids);
    expect(st.inCalls.map((c) => c.length)).toEqual([200, 5]);
    expect(out).toEqual(new Map([["m204", "m204@example.com"]]));
  });
});
