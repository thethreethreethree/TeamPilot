import { describe, it, expect, vi, beforeEach } from "vitest";
import { topicSuggestRunKey } from "@/lib/coach/v5/paidRunKeys";
// The run claim (sweep 2026-12-26): the real withAiRunClaim over a stand-in once_claims store that holds a key while its run goes.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["claim", c.key]);
    if (claims.held.has(c.key)) return "taken";
    claims.held.add(c.key);
    return "won";
  },
  releaseOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["release", c.key]);
    claims.held.delete(c.key);
  },
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

/** POST topic-groups/suggest: managers only; only 2+-call ungrouped topics go to the model; nothing is stored. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "m1", companyId: "co1" }))));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
const st = vi.hoisted(() => ({ prompt: "", text: "" }));
vi.mock("@/lib/claude", () => ({
  topicGroupCoach: vi.fn(async (a: { userMessage: string }) => {
    st.prompt = a.userMessage;
    return { text: st.text, suppressed: false };
  }),
}));
vi.mock("@/lib/coach/remote/marketRead", () => ({
  readMarketInputs: vi.fn(async () => ({
    ok: true,
    calls: ["a", "b"].map((id) => ({ sessionId: id, startedAt: "2026-11-20T10:00:00Z", outcome: null })),
    intel: new Map([
      ["a", { competitors: [], topics: ["pricing", "monthly price", "Jane's dog"] }],
      ["b", { competitors: [], topics: ["pricing", "monthly price"] }],
    ]),
  })),
  readTopicGroups: vi.fn(async () => ({ ok: true, groups: [] })),
}));

import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { POST } from "../route";

const req = () => new Request("http://x/api", { method: "POST", body: JSON.stringify({ module: "remote_sales" }) }) as never;
beforeEach(() => {
  st.prompt = "";
});

describe("topic-groups/suggest", () => {
  it("managers only", async () => {
    (requireSalesCoachManager as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    expect((await POST(req())).status).toBe(403);
  });
  it("sends only topics on 2+ calls and returns checked suggestions with their counts", async () => {
    st.text = '{"groups":[{"name":"Price","members":["pricing","monthly price"]}]}';
    const j = await (await POST(req())).json();
    expect(st.prompt).toContain("pricing — 2");
    expect(st.prompt).not.toContain("Jane");
    expect(j).toEqual({ offered: 2, suggestions: [{ name: "Price", members: ["pricing", "monthly price"], counts: [2, 2] }] });
  });
  it("unreadable model output is a 502, not an empty list", async () => {
    st.text = "sorry";
    expect((await POST(req())).status).toBe(502);
  });
});

describe("topic-groups/suggest run claim (sweep 2026-12-26)", () => {
  it("a second press while the first is written is a 409 busy answer, and the suggestions are paid for once", async () => {
    const { topicGroupCoach } = await import("@/lib/claude");
    let finish!: () => void;
    let paid = 0;
    vi.mocked(topicGroupCoach).mockImplementationOnce(async () => {
      paid += 1;
      await new Promise<void>((r) => (finish = r));
      return { text: '{"groups":[]}', suppressed: false } as never;
    });
    const first = POST(req());
    await vi.waitFor(() => expect(paid).toBe(1));
    const second = await POST(req());
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    finish();
    expect((await first).status).toBe(200);
    expect(paid).toBe(1);
    const key = topicSuggestRunKey("m1", "remote_sales");
    expect(claims.calls).toEqual([["claim", key], ["claim", key], ["release", key]]);
  });
  it("released when the run fails", async () => {
    const { topicGroupCoach } = await import("@/lib/claude");
    vi.mocked(topicGroupCoach).mockRejectedValueOnce(new Error("model down"));
    await expect(POST(req())).rejects.toThrow("model down");
    expect(claims.calls.map((c) => c[0])).toEqual(["claim", "release"]);
  });
});
