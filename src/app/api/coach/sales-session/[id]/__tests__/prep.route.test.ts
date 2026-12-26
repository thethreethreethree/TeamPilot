import { describe, it, expect, vi, beforeEach } from "vitest";
import { salesPrepRunKey } from "@/lib/coach/v5/paidRunKeys";

/**
 * POST /api/coach/sales-session/[id]/prep (sweep 2026-12-26). The prep is never stored, so a second press, a reload or a
 * second tab while the first was still being written paid for it again. The route now holds a run claim keyed on the
 * asker and the call (the id read back, not the URL): the second press is a 409 busy answer and the prep is paid for once.
 */
// The run claim: the real withAiRunClaim over a stand-in once_claims store that holds a key while its run goes.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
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
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } })) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
const S1 = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: S1 })) }));
vi.mock("@/lib/coach/v5/salesPrep", () => ({ generatePrep: vi.fn() }));

import { getSession } from "@/lib/data/salesCoach";
import { generatePrep } from "@/lib/coach/v5/salesPrep";
import { POST } from "../prep/route";

const call = (id = S1) => POST(new Request("http://x/api", { method: "POST" }) as never, { params: Promise.resolve({ id }) });
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
  vi.mocked(generatePrep).mockReset();
  vi.mocked(getSession).mockResolvedValue({ id: S1 } as never);
});

describe("prep run claim", () => {
  it("a second press while the first is written is a 409 busy answer, and the prep is paid for once", async () => {
    let finish!: () => void;
    vi.mocked(generatePrep).mockImplementationOnce(async () => {
      await new Promise<void>((r) => (finish = r));
      return { hasContent: true } as never;
    });
    const first = call();
    await vi.waitFor(() => expect(generatePrep).toHaveBeenCalledTimes(1));
    const second = await call();
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    finish();
    expect((await first).status).toBe(200);
    expect(generatePrep).toHaveBeenCalledTimes(1);
    const key = salesPrepRunKey("u1", S1);
    expect(claims.calls).toEqual([["claim", key], ["claim", key], ["release", key]]);
  });
  it("the key is the call read back, not the raw URL; a call the caller can't open takes no claim", async () => {
    vi.mocked(generatePrep).mockResolvedValue({ hasContent: true } as never);
    await call("x".repeat(500));
    expect(claims.calls[0]).toEqual(["claim", salesPrepRunKey("u1", S1)]);
    claims.calls = [];
    vi.mocked(getSession).mockResolvedValue(null as never);
    expect((await call()).status).toBe(404);
    expect(claims.calls).toEqual([]);
  });
});
