import { describe, it, expect, vi } from "vitest";

// Cross-exam round 72 (claim 2): the decision route writes the rep's own words (situation, diagnosis, proposal) as an event about
// the call. After an erasure 0616's guard refuses it ("RSS: call erased"), and the route still answers 500 "Try again"
// instead of the one true sentence (410, erased: true) — a retry can never succeed.
const insert = vi.fn();
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/validate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/validate")>()),
  readBody: async () => ({ situation: "Jane pushed back on price", userDiagnosis: "d", userProposal: "p" }),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co1" }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: async () => ({ id: "s1" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ insert: (v: unknown) => insert(v) }),
  }),
}));

import { POST } from "../route";

describe("cross-exam round 72: decision on an erased call", () => {
  it("answers 410 with the erased sentence, not 500 'Try again'", async () => {
    insert.mockResolvedValue({ error: { code: "P0001", message: "RSS: call erased — this call's words were erased on request, so nothing written from them is stored again" } });
    const res = await POST({} as never, { params: Promise.resolve({ id: "s1" }) });
    const j = await res.json();
    expect({ status: res.status, body: j }).toEqual({
      status: 410,
      body: { error: "This call was erased at a customer's request, so nothing can be added to it.", erased: true },
    });
  });
});
