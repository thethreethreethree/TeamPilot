import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "./_supabaseMock";

/**
 * claimConversation is the MANUAL counterpart to routeNewConversation (an agent
 * takes a conversation from the inbox). It carries the SAME §3.3 ai_responding
 * coupling: claiming MUST flip ai_responding=false so the inbound/messages routes
 * stop AI-replying over the human who took it. A refactor dropping that flag = the
 * AI overtakes the agent (§3.3), and nothing else would catch it. routeNewConversation's
 * test pins the AUTO path; this pins the MANUAL one. Also pins the strictMutate honesty
 * guard — a 0-row write (RLS drop / gone id) must THROW, not silently "succeed".
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { claimConversation, assignConversationToAgent, ConversationTakenError } from "../care";

type Call = [string, unknown[]];
function findUpdate(calls: Call[]): Record<string, unknown> | undefined {
  const hit = calls.find(([m]) => m === "update");
  return hit ? (hit[1][0] as Record<string, unknown>) : undefined;
}

describe("claimConversation — §3.3 ai_responding coupling", () => {
  let calls: Call[];
  beforeEach(() => {
    calls = [];
  });

  it("assigns the agent, flips ai_responding=false, and moves to in_conversation", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ support_conversations: { data: [{ id: "c1" }] } }, calls) as never
    );

    await claimConversation({ conversationId: "c1", agentId: "a1", expectedAssignee: null });

    // THE §3.3 coupling: claiming must stop the AI from replying over the agent.
    expect(findUpdate(calls)).toEqual({
      assigned_agent_id: "a1",
      ai_responding: false,
      status: "in_conversation",
    });
    // Scoped to the target conversation.
    expect(calls.some(([m, a]) => m === "eq" && a[0] === "id" && a[1] === "c1")).toBe(true);
    // ...and only while it is still unassigned, the state the claim was decided on (2026-12-21).
    expect(calls.some(([m, a]) => m === "is" && a[0] === "assigned_agent_id" && a[1] === null)).toBe(true);
  });

  it("THROWS when the write hits 0 rows (strictMutate — RLS drop / gone id, not a silent ok)", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ support_conversations: { data: [] } }, calls) as never
    );
    await expect(
      claimConversation({ conversationId: "nope", agentId: "a1", expectedAssignee: null })
    ).rejects.toThrow();
  });
});

describe("claimConversation / assign — two agents at once (review 2026-12-21)", () => {
  /** 1st from = prior read, 2nd = the conditional update (0 rows), 3rd = the re-read of who holds it now. */
  function lostRace(nowHeldBy: string | null, calls: Call[]) {
    let n = 0;
    return makeSupabaseClient(
      {
        support_conversations: () => {
          n++;
          if (n === 1) return { data: { ai_responding: true }, error: null };
          if (n === 2) return { data: [], error: null };
          return { data: { assigned_agent_id: nowHeldBy }, error: null };
        },
      },
      calls
    );
  }

  it("the second claim is told someone else took it, and posts no hand-off notice", async () => {
    const calls: Call[] = [];
    vi.mocked(createClient).mockResolvedValue(lostRace("a2", calls) as never);
    await expect(claimConversation({ conversationId: "c1", agentId: "a1", expectedAssignee: null })).rejects.toBeInstanceOf(ConversationTakenError);
  });

  it("taking over a colleague's conversation lands only while that colleague still holds it", async () => {
    const calls: Call[] = [];
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ support_conversations: () => ({ data: [{ id: "c1" }], error: null }) }, calls) as never
    );
    await claimConversation({ conversationId: "c1", agentId: "a1", expectedAssignee: "a2" });
    expect(calls.some(([m, a]) => m === "eq" && a[0] === "assigned_agent_id" && a[1] === "a2")).toBe(true);
  });

  it("a regular agent's assign is refused as taken when the holder changed under it", async () => {
    const calls: Call[] = [];
    let n = 0;
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient(
        { support_conversations: () => (n++ === 0 ? { data: [], error: null } : { data: { assigned_agent_id: "a3" }, error: null }) },
        calls
      ) as never
    );
    await expect(
      assignConversationToAgent({ conversationId: "c1", targetAgentId: "a2", expectedAssignee: "a1" })
    ).rejects.toBeInstanceOf(ConversationTakenError);
  });

  it("a refused write by an unchanged holder is a plain failure, not a race", async () => {
    const calls: Call[] = [];
    vi.mocked(createClient).mockResolvedValue(lostRace(null, calls) as never);
    const err = await claimConversation({ conversationId: "c1", agentId: "a1", expectedAssignee: null }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ConversationTakenError);
  });
});
