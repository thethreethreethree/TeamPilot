import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * GET /api/care/agent/tenant — the email channel (review 2026-12-14). The inbound address needs only the host domain,
 * but agent replies also need the Postmark token; the settings page said replies are emailed back whenever an address
 * showed. The route now says whether outbound email is on, so the page can say when it is not.
 */
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: async () => ({ ok: true, isAdmin: true, companyId: "co1", agentId: "a1" }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.upsert = () => Promise.resolve({ error: null });
      q.select = () => q;
      q.eq = () => q;
      q.single = async () => ({ data: { company_id: "co1", inbound_email_local_part: "acme" }, error: null });
      return q;
    },
  }),
}));

import { GET } from "../route";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("GET tenant — outboundEmailConfigured", () => {
  it("an address with no Postmark token says outbound is off", async () => {
    process.env.CARE_EMAIL_HOST_DOMAIN = "mail.example.com";
    delete process.env.POSTMARK_SERVER_TOKEN;
    const body = await (await GET()).json();
    expect(body.inboundEmailAddress).toBe("acme@mail.example.com");
    expect(body.outboundEmailConfigured).toBe(false);
  });
  it("both set says outbound is on", async () => {
    process.env.CARE_EMAIL_HOST_DOMAIN = "mail.example.com";
    process.env.POSTMARK_SERVER_TOKEN = "test-token";
    const body = await (await GET()).json();
    expect(body.outboundEmailConfigured).toBe(true);
  });
});
