import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * MEDIUM error-as-no-data sweep (2026-08-10) for the C.A.R.E list/aggregate reads that destructured only `data`,
 * so a transient DB error silently became [] / null and misled: an empty event timeline ("nothing happened"),
 * an empty tag picker (agent recreates tags), a blank knowledge base (false "no institutional memory"), "nothing
 * due" on the review queue, a returning customer read as a first-timer, an agent read as offline, an empty team
 * ("no coverage"), "no recurring problems", and a false-clean coach-risk bill. Now they throw on a read error;
 * [] / null are reserved for genuine empty. Detection-true: each rejects on error (fails on the pre-fix reads).
 */

let SERVER: { data: unknown; error: { message: string } | null } = { data: null, error: null };
// Per-table override for a read that must fail AFTER an earlier read succeeded.
let BY_TABLE: Record<string, { data: unknown; error: { message: string } | null }> = {};

// Only the query-builder returned by `.from(...)` is thenable (resolves to {data,error} when awaited); the client
// itself must not be, or `await createServerClient()` would collapse to the query result.
function client(getResult: () => unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "is", "in", "not", "gte", "lte", "order", "limit", "range", "maybeSingle", "or", "update", "insert"]) {
    q[m] = () => q;
  }
  return {
    from: (table: string) => {
      const t: Record<string, unknown> = { ...q };
      for (const m of Object.keys(q)) t[m] = () => t;
      (t as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve(BY_TABLE[table] ?? getResult());
      return t;
    },
  };
}
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client(() => SERVER)) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client(() => SERVER)) }));

import {
  fetchConversationEvents,
  listTags,
  listDueDurabilityChecks,
  fetchCustomerPriorConversations,
  fetchAgentPresence,
  fetchTeamPresence,
  listKnowledgeResolutions,
  detectSupportPatterns,
  detectCoachRiskPatterns,
  listCannedResponses,
  findSimilarResolutions,
  markReadingComplete,
  captureCoPilotEdit,
  countCareConversationsThisMonth,
} from "../care";

const ERR = { data: null, error: { message: "connection reset" } };

beforeEach(() => {
  SERVER = { data: null, error: null };
  BY_TABLE = {};
});

describe("C.A.R.E MEDIUM reads — classify the error (no error-as-no-data)", () => {
  it("fetchConversationEvents THROWS on error (not an empty timeline)", async () => {
    SERVER = ERR;
    await expect(fetchConversationEvents("c1")).rejects.toThrow(/Failed to load the conversation events/i);
  });
  it("fetchConversationEvents returns [] on a genuinely event-less conversation (no error)", async () => {
    SERVER = { data: [], error: null };
    expect(await fetchConversationEvents("c1")).toEqual([]);
  });
  it("listTags THROWS on error (not an empty tag picker)", async () => {
    SERVER = ERR;
    await expect(listTags()).rejects.toThrow(/Failed to load the support tags/i);
  });
  it("listDueDurabilityChecks THROWS on error (not 'nothing due')", async () => {
    SERVER = ERR;
    await expect(listDueDurabilityChecks("co1")).rejects.toThrow(/Failed to load the due durability checks/i);
  });
  it("fetchCustomerPriorConversations THROWS on error (not a false first-timer)", async () => {
    SERVER = ERR;
    await expect(
      fetchCustomerPriorConversations({ customerId: "cust1", excludeConversationId: "c1" })
    ).rejects.toThrow(/Failed to load the customer's prior conversations/i);
  });
  it("fetchAgentPresence THROWS on error (not 'offline')", async () => {
    SERVER = ERR;
    await expect(fetchAgentPresence("a1")).rejects.toThrow(/Failed to load the agent's presence/i);
  });
  it("fetchAgentPresence returns null on a genuine no-presence-row (no error)", async () => {
    SERVER = { data: null, error: null };
    expect(await fetchAgentPresence("a1")).toBeNull();
  });
  it("fetchTeamPresence THROWS on error (not an empty team / 'no coverage')", async () => {
    SERVER = ERR;
    await expect(fetchTeamPresence("co1")).rejects.toThrow(/Failed to load the team presence/i);
  });
  it("fetchTeamPresence THROWS when the open-conversation load fails (not every agent at 0 load) — review 2026-12-14", async () => {
    BY_TABLE = {
      care_agent_state: { data: [{ agent_id: "a1", status: "online", max_concurrent: 3, channels: ["chat"] }], error: null },
      support_conversations: ERR,
    };
    await expect(fetchTeamPresence("co1")).rejects.toThrow(/team presence open conversations failed/i);
  });
  it("listKnowledgeResolutions THROWS on error (not a blank knowledge base)", async () => {
    SERVER = ERR;
    await expect(listKnowledgeResolutions({ companyId: "co1" })).rejects.toThrow(
      /Failed to load the knowledge resolutions/i
    );
  });
  it("detectSupportPatterns THROWS on error (not 'no recurring problems')", async () => {
    SERVER = ERR;
    await expect(detectSupportPatterns({})).rejects.toThrow(
      /Failed to load resolutions for pattern detection/i
    );
  });
  it("detectCoachRiskPatterns THROWS on error (not a false-clean bill)", async () => {
    SERVER = ERR;
    await expect(detectCoachRiskPatterns({ companyId: "co1" })).rejects.toThrow(
      /Failed to load messages for coach-risk detection/i
    );
  });

describe("C.A.R.E agent helpers fail loud (review 2026-12-14)", () => {
  it("listCannedResponses THROWS on error (not 'the team has no saved replies')", async () => {
    SERVER = ERR;
    await expect(listCannedResponses("co1")).rejects.toThrow(/Failed to load the canned responses/i);
  });
  it("findSimilarResolutions THROWS on error (not 'no precedent')", async () => {
    SERVER = ERR;
    await expect(findSimilarResolutions({ companyId: "co1", searchTerms: ["refund"] })).rejects.toThrow(
      /Failed to load similar resolutions/i
    );
  });
  it("markReadingComplete THROWS on error (the route no longer answers ok for an unstamped read phase)", async () => {
    SERVER = ERR;
    await expect(markReadingComplete("c1")).rejects.toThrow(/Failed to mark the read phase complete/i);
  });
  it("captureCoPilotEdit THROWS on error so the caller can log the lost learning sample", async () => {
    SERVER = ERR;
    await expect(
      captureCoPilotEdit({ conversationId: "c1", companyId: "co1", agentId: "a1", aiDraft: "d", aiReasoning: null, agentSent: "s" })
    ).rejects.toThrow(/Failed to capture the Co-Pilot edit/i);
  });
  it("the happy paths still resolve", async () => {
    SERVER = { data: [], error: null };
    expect(await listCannedResponses("co1")).toEqual([]);
    expect(await findSimilarResolutions({ companyId: "co1", searchTerms: [] })).toEqual([]);
    await expect(markReadingComplete("c1")).resolves.toBeUndefined();
  });
});

describe("C.A.R.E widget quota count fails loud (review 2026-12-14)", () => {
  it("countCareConversationsThisMonth THROWS on error — a 0 skipped the monthly quota", async () => {
    SERVER = ERR;
    await expect(countCareConversationsThisMonth("co1")).rejects.toThrow(/count this month's conversations/i);
  });
});
});
