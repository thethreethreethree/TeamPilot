import { describe, it, expect, vi } from "vitest";

/**
 * Cross-exam round 69 (commit 280824c65): GET /live-tips reads `.order("id", { ascending: true }).limit(200)`, i.e. the
 * OLDEST 200 tips. CallLiveTips takes `tips.at(-1)` as the newest for the rep's card and polls every 5 s. On a call with
 * more than 200 tips (20 a minute per sender is allowed, several listeners can send), every tip after the 200th is never
 * returned: the rep's card stops changing and the list ends at the 200th, with nothing saying so.
 * Proof: a faithful fake that honours order + limit over 250 stored tips; the newest (id 250) must be in the answer.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null, noteRateLimitHit: () => {} }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
const stored = Array.from({ length: 250 }, (_, i) => ({ id: i + 1, sender_id: "mgr1", body: `tip ${i + 1}`, created_at: "2027-01-02T10:00:00Z", client_key: "k" }));
function table(rows: Array<Record<string, unknown>>) {
  let asc = true;
  let lim = Infinity;
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in"]) q[m] = () => q;
  q.order = (_c: string, o?: { ascending?: boolean }) => ((asc = o?.ascending !== false), q);
  q.limit = (n: number) => ((lim = n), q);
  q.then = (res: (v: unknown) => unknown) => {
    const sorted = [...rows].sort((a, b) => (Number(a.id) - Number(b.id)) * (asc ? 1 : -1));
    return Promise.resolve({ data: sorted.slice(0, lim), error: null }).then(res);
  };
  return q;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: () => table(stored) }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => table([{ id: "mgr1", full_name: "Mara" }]) }) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: "s1", companyId: "co1", agentId: "rep1", context: "phone", status: "active" })) }));
vi.mock("@/lib/coach/remote/liveAudio", () => ({ liveListenNoted: vi.fn(async () => true) }));

import { GET } from "../route";

describe("cross-exam round 69: the newest tips on a long call", () => {
  it("the newest tip is returned (the rep's card shows tips.at(-1))", async () => {
    const r = new Request("http://t/api/coach/remote/s1/live-tips") as unknown as Request & { nextUrl: URL };
    r.nextUrl = new URL(r.url);
    const res = await GET(r as never, { params: Promise.resolve({ id: "s1" }) });
    const j = (await res.json()) as { tips: Array<{ id: number }> };
    expect(j.tips.at(-1)?.id).toBe(250);
    // Review round 70: the newest 200, oldest first (51..250).
    expect(j.tips).toHaveLength(200);
    expect(j.tips[0]?.id).toBe(51);
  });
});
