import { describe, it, expect, vi, beforeEach } from "vitest";

/** An incomplete model reply is refused BEFORE it is saved: stored, it crashed the card for the whole thread. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/claude", () => ({ proposeDecisionDialogue: vi.fn() }));
// The run claim (sweep 2026-12-26): a stand-in once_claims store that always lets the run go ahead.
vi.mock("@/lib/coach/remote/onceClaims", () => ({ claimOnce: async () => "won", releaseOnce: async () => {}, releaseStaleOnce: async () => false }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));

import { createClient } from "@/lib/supabase/server";
import { proposeDecisionDialogue } from "@/lib/claude";
import { POST } from "../route";

const asMock = (x: unknown) => x as ReturnType<typeof vi.fn>;
const ID = "9948c645-c094-4477-84f4-c7acdbeb2bb6";
const dialogue = { id: ID, company_id: "co1", topic_id: "t1", phase: "respond", situation: "s", user_diagnosis: "d", user_proposal: "p" };
const updates: unknown[] = [];

function sb() {
  const chain = (t: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    c.select = () => c;
    c.eq = () => c;
    c.is = () => c;
    c.update = (v: unknown) => (updates.push(v), c);
    c.insert = () => ({ then: (f: (r: { error: null }) => void) => (f({ error: null }), Promise.resolve()) });
    c.maybeSingle = async () => ({ data: t === "chat_topic_decisions" ? (updates.length ? { ...dialogue, ...(updates.at(-1) as object) } : dialogue) : { user_id: "u1", left_at: null }, error: null });
    c.single = async () => ({ data: { ...dialogue, system_response: updates.at(-1) }, error: null });
    return c;
  };
  return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: chain };
}
const call = () => POST({} as never, { params: Promise.resolve({ id: ID }) });
const full = { engagement: "e", addedPerspective: "", suggestion: { action: "a", why: "w" }, comparison: "c" };

beforeEach(() => {
  vi.clearAllMocks();
  updates.length = 0;
  asMock(createClient).mockResolvedValue(sb());
});

describe("POST /api/chat/topic-decisions/[id]/respond — the reply is checked before it is saved", () => {
  it("a reply without a suggestion answers 502 and saves nothing", async () => {
    asMock(proposeDecisionDialogue).mockResolvedValue({ text: JSON.stringify({ engagement: "e", comparison: "c" }), provider: "p", model: "m" });
    const res = await call();
    expect(res.status).toBe(502);
    expect(updates).toEqual([]);
  });

  it("a complete reply is saved as the four parts only", async () => {
    asMock(proposeDecisionDialogue).mockResolvedValue({ text: JSON.stringify({ ...full, extra: 1 }), provider: "p", model: "m" });
    expect((await call()).status).toBe(200);
    expect(updates).toEqual([{ system_response: full, phase: "respond" }]);
  });
});
