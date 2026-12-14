import { describe, it, expect, vi } from "vitest";

/**
 * requireCareAgent (review 2026-12-14): a failed profile read told a support agent "Care is agent-only" — a database
 * fault answered as missing access. It is a retryable server error now; a real non-agent is still refused.
 */
const state = vi.hoisted(() => ({ profile: null as unknown, error: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.profile, error: state.error }) }) }) }),
  }),
}));

import { requireCareAgent } from "../careAgentAuth";

describe("requireCareAgent", () => {
  it("a failed profile read is a 500, not 'agent-only'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.profile = null;
    state.error = { code: "57014", message: "statement timeout" };
    const r = await requireCareAgent();
    expect(r).toMatchObject({ ok: false, status: 500 });
  });
  it("a member who is not an agent is still refused with 403", async () => {
    state.profile = { is_support_agent: false, role: "member", company_id: "c1", status: "active" };
    state.error = null;
    expect(await requireCareAgent()).toMatchObject({ ok: false, status: 403 });
  });
  it("a support agent gets through", async () => {
    state.profile = { is_support_agent: true, role: "member", company_id: "c1", status: "active" };
    state.error = null;
    expect(await requireCareAgent()).toMatchObject({ ok: true, companyId: "c1" });
  });
});
