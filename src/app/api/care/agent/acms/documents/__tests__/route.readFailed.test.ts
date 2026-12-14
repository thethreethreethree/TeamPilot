import { describe, it, expect, vi } from "vitest";

/**
 * The knowledge documents list (review 2026-12-14): a failed read was returned as no documents, so the settings
 * page showed an admin their uploaded knowledge as gone. It now answers 500 and the panel shows its error.
 */
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: async () => ({ ok: true, companyId: "c1" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: null, error: { message: "timeout" } });
    q.then = (res: (v: unknown) => unknown) => res({ data: null, error: { message: "timeout" } });
    return { from: () => q };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { GET } from "../route";

describe("GET /api/care/agent/acms/documents — a failed read", () => {
  it("answers 500, not an empty list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(500);
    expect((await res.json()).versions).toBeUndefined();
  });
});
