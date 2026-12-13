import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn() }));
const st = vi.hoisted(() => ({ snaps: { data: [] as unknown[], error: null as unknown }, reads: 0 }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "in", "order"]) b[m] = () => b;
      b.range = async (from: number) => (st.reads++, st.snaps.error ? st.snaps : { data: from > 0 ? [] : st.snaps.data, error: null });
      return b;
    },
  }),
}));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { GET } from "../route";

const req = { nextUrl: new URL("http://x/api") } as never;
const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

beforeEach(() => {
  vi.mocked(resolveApiAuth).mockResolvedValue({ userId: "me", companyId: "c1" } as never);
  st.snaps = { data: [], error: null };
  st.reads = 0;
});

describe("GET deal-warning-limits/outcomes (C-DEAL-28)", () => {
  it("closed deals of the last year only, split by their nightly warnings", async () => {
    vi.mocked(listProspects).mockResolvedValue([
      { id: "w", status: "won", closedAt: ago(10) },
      { id: "l", status: "lost", closedAt: ago(20) },
      { id: "old", status: "won", closedAt: ago(400) },
      { id: "o", status: "open", closedAt: null },
    ] as never);
    st.snaps = { data: [{ id: 1, prospect_id: "l", reasons: ["gone_quiet"] }, { id: 2, prospect_id: "w", reasons: [] }], error: null };
    const j = await (await GET(req)).json();
    expect(j).toMatchObject({ deals: 2, won: 1, windowDays: 365 });
    expect(j.rows).toEqual([{ reason: "gone_quiet", carried: 1, carriedWon: 0, others: 1, othersWon: 1, carriedRate: null, othersRate: null }]);
  });
  it("nothing closed reads no history; a failed read is a 500", async () => {
    vi.mocked(listProspects).mockResolvedValue([{ id: "o", status: "open", closedAt: null }] as never);
    expect(await (await GET(req)).json()).toMatchObject({ deals: 0, rows: [] });
    expect(st.reads).toBe(0);
    vi.mocked(listProspects).mockResolvedValue(null);
    expect((await GET(req)).status).toBe(500);
    vi.mocked(listProspects).mockResolvedValue([{ id: "w", status: "won", closedAt: ago(1) }] as never);
    st.snaps = { data: null as never, error: { message: "x" } };
    expect((await GET(req)).status).toBe(500);
  });
});
