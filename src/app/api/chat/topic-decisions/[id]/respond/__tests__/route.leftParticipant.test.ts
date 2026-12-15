import { describe, it, expect, vi, beforeEach } from "vitest";

/** A participant who left the topic is refused before the paid model runs (review 2026-12-14). */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/claude", () => ({ proposeDecisionDialogue: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { proposeDecisionDialogue } from "@/lib/claude";
import { POST } from "../route";

const asMock = (x: unknown) => x as ReturnType<typeof vi.fn>;
const dialogue = { id: "9948c645-c094-4477-84f4-c7acdbeb2bb6", company_id: "co1", topic_id: "t1", phase: "awaiting_system" };

function sb(participant: unknown) {
  const chain = (data: unknown): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    c.select = () => c;
    c.eq = () => c;
    c.maybeSingle = async () => ({ data, error: null });
    return c;
  };
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => chain(t === "chat_topic_decisions" ? dialogue : t === "chat_participants" ? participant : null),
  };
}
const call = () => POST({} as never, { params: Promise.resolve({ id: "9948c645-c094-4477-84f4-c7acdbeb2bb6" }) });

beforeEach(() => vi.clearAllMocks());

describe("POST /api/chat/topic-decisions/[id]/respond — active participants only", () => {
  it("403 for a participant who left, and no model call", async () => {
    asMock(createClient).mockResolvedValue(sb({ user_id: "u1", left_at: "2026-12-01T00:00:00Z" }));
    expect((await call()).status).toBe(403);
    expect(proposeDecisionDialogue).not.toHaveBeenCalled();
  });

  it("403 for a non-participant", async () => {
    asMock(createClient).mockResolvedValue(sb(null));
    expect((await call()).status).toBe(403);
  });
});
