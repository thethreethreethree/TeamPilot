import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({
  auth: { ok: true, companyId: "co1" } as Record<string, unknown>,
  convCompany: "co1",
  marked: [] as string[],
  searched: [] as unknown[],
}));
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: async () => st.auth }));
vi.mock("@/lib/data/care", () => ({
  fetchEnrichedConversation: async () => ({ customerId: null, readingCompleteAt: null }),
  fetchAgentConversation: async () => ({
    conversation: { companyId: st.convCompany },
    messages: [
      { authorType: "customer", body: "My router keeps dropping the connection every evening" },
      { authorType: "agent", body: "Sorry to hear that" },
    ],
  }),
  fetchCustomerPriorConversations: async () => [],
  findSimilarResolutions: async (a: unknown) => { st.searched.push(a); return []; },
  markReadingComplete: async (id: string) => { st.marked.push(id); },
}));

import { GET, POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({ id: ID }) };
const req = () => new NextRequest(`http://x/api/care/agent/conversations/${ID}/read`, { method: "POST" });

beforeEach(() => { st.auth = { ok: true, companyId: "co1" }; st.convCompany = "co1"; st.marked = []; st.searched = []; });

describe("care conversation read phase", () => {
  it("GET searches past resolutions in the caller's company by the customer's own words, without stop words", async () => {
    const res = await GET(req(), ctx);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.keywords).toEqual(["router", "keeps", "dropping", "connection", "every", "evening"]);
    expect(st.searched[0]).toMatchObject({ companyId: "co1", excludeConversationId: ID });
  });

  it("another company's conversation is a 404 for both reading and marking, and nothing is stamped", async () => {
    st.convCompany = "co2";
    expect((await GET(req(), ctx)).status).toBe(404);
    expect((await POST(req(), ctx)).status).toBe(404);
    expect(st.marked).toEqual([]);
    expect(st.searched).toEqual([]);
  });

  it("POST stamps the read phase for the caller's own conversation", async () => {
    expect((await POST(req(), ctx)).status).toBe(200);
    expect(st.marked).toEqual([ID]);
  });

  it("a non-uuid id is a 404 before any lookup", async () => {
    expect((await POST(req(), { params: Promise.resolve({ id: "x" }) })).status).toBe(404);
  });
});
