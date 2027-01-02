import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Supervisor round 72 (B2): for 15 minutes after one of a deal's calls is erased the database refuses a deal brief, the
 * AI Deal Reviewer's suggestions and AI deal fields (0618). The brief paid for the AI first and then said "try again".
 * The window is now checked before the AI runs: inside it nothing is paid for, and the person is told when to come back.
 */
const st = vi.hoisted(() => ({ links: [] as Array<{ session_id: string }>, erasedAt: {} as Record<string, string>, linkError: false, sessError: false, ai: vi.fn(), gtSeen: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("../playbook", async (o) => ({ ...(await o<typeof import("../playbook")>()), callsBlock: () => "calls" }));
vi.mock("@/lib/claude", () => ({ dealBriefCoach: (...a: unknown[]) => (st.ai(...a), Promise.resolve({ suppressed: false, text: "{}" })) }));
import { dealCallJustErased, DEAL_ERASE_WINDOW_MS } from "../dealEraseWait";
import { writeDealBrief } from "../dealBriefRun";

function admin() {
  return {
    from: (t: string) => {
      if (t === "remote_prospect_calls") {
        const b = { select: () => b, eq: () => b, order: () => b, range: async (f: number, t: number) => (st.linkError ? { data: null, error: { message: "timeout" } } : { data: st.links.slice(f, t + 1), error: null }) };
        return b;
      }
      if (t === "coaching_sessions") {
        let ids: string[] = [];
        let since = "";
        const b = {
          select: () => b,
          in: (_k: string, v: string[]) => { ids = v; return b; },
          gt: (_k: string, v: string) => { since = v; st.gtSeen.push(v); return b; },
          limit: async () => st.sessError ? { data: null, error: { message: "timeout" } } : ({ data: ids.filter((id) => st.erasedAt[id] && st.erasedAt[id]! > since).map((id) => ({ id })), error: null }) as never,
        };
        return b;
      }
      // deal_briefs: nothing stored yet.
      const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: null, error: null }), insert: async () => ({ error: null }) };
      return b;
    },
  } as never;
}
beforeEach(() => { st.links = [{ session_id: "s1" }, { session_id: "s2" }]; st.erasedAt = {}; st.linkError = false; st.sessError = false; st.ai.mockClear(); st.gtSeen = []; });

describe("supervisor round 72: a deal call erased in the last 15 minutes", () => {
  it("is seen inside the window and not after it", async () => {
    st.erasedAt.s2 = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(await dealCallJustErased(admin(), "p1")).toBe(true);
    st.erasedAt.s2 = new Date(Date.now() - 16 * 60_000).toISOString();
    expect(await dealCallJustErased(admin(), "p1")).toBe(false);
    const since = Date.parse(st.gtSeen[st.gtSeen.length - 1]!);
    expect(Math.abs(Date.now() - DEAL_ERASE_WINDOW_MS - since)).toBeLessThan(5_000);
  });
  it("a failed read is unknown, not 'not erased'", async () => {
    st.linkError = true;
    expect(await dealCallJustErased(admin(), "p1")).toBeNull();
  });
  it("the brief asks no AI inside the window and says so", async () => {
    st.erasedAt.s1 = new Date(Date.now() - 60_000).toISOString();
    const r = await writeDealBrief(admin(), { companyId: "co1", prospectId: "p1", actorId: "u1", aiCompanyId: "co1", calls: [{ sessionId: "s1", version: 1, lines: [] } as never] });
    expect(r).toBe("just_erased");
    expect(st.ai).not.toHaveBeenCalled();
  });
  it("outside the window the brief asks the AI", async () => {
    await writeDealBrief(admin(), { companyId: "co1", prospectId: "p1", actorId: "u1", aiCompanyId: "co1", calls: [{ sessionId: "s1", version: 1, lines: [] } as never] });
    expect(st.ai).toHaveBeenCalledTimes(1);
  });
});

describe("review round 73: the window check past the first 100 calls, and a failed call read", () => {
  it("a deal with more than 100 calls: an erased call past the first 100 is seen", async () => {
    st.links = Array.from({ length: 250 }, (_, i) => ({ session_id: `s${String(i).padStart(3, "0")}` }));
    st.erasedAt.s240 = new Date(Date.now() - 60_000).toISOString();
    expect(await dealCallJustErased(admin(), "p1")).toBe(true);
  });
  it("a failed read of the calls is unknown, not 'not erased'", async () => {
    st.sessError = true;
    expect(await dealCallJustErased(admin(), "p1")).toBeNull();
  });
});
