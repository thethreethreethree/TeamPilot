import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/sales-session/why-patterns (Sessions Phase 4; sweep 2026-12-26). Pinned: POST holds a run claim per rep, so a
 * second press while the first is still building is a 409 `building` and the patterns are built once; GET says when
 * the stored set was made, so a page whose answer was lost can tell the set its press made.
 */
const claim = vi.hoisted(() => ({ held: new Set<string>(), keys: [] as string[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; companyId: string }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(`${a.companyId}|${a.key}`);
      if (claim.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.held.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.held.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) } })) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
const SET = { hasEnoughData: true, whysAnalyzed: 6, patterns: [], note: "", failed: false };
vi.mock("@/lib/coach/v5/salesWhyPatterns", () => ({
  MIN_WHYS: 5,
  gatherWhyPairs: vi.fn(async () => [1, 2, 3, 4, 5, 6]),
  readStoredWhyPatternsAt: vi.fn(async () => ({ patterns: SET, at: "2026-12-26T10:00:00Z" })),
  generateWhyPatterns: vi.fn(async () => SET),
  storeWhyPatterns: vi.fn(async () => {}),
}));

import { generateWhyPatterns, storeWhyPatterns } from "@/lib/coach/v5/salesWhyPatterns";
import { GET, POST } from "../route";

const req = () => ({ headers: new Headers() }) as unknown as Parameters<typeof POST>[0];
beforeEach(() => {
  vi.mocked(generateWhyPatterns).mockClear();
  vi.mocked(storeWhyPatterns).mockClear();
  claim.keys = [];
});

describe("why patterns", () => {
  it("GET serves the stored set and when it was stored", async () => {
    const j = await (await GET()).json();
    expect(j).toMatchObject({ stored: SET, storedAt: "2026-12-26T10:00:00Z", whysAvailable: 6, gateMet: true, stale: false });
  });
  it("a second press while the first is building is a 409 building, and the patterns are built and stored once", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(generateWhyPatterns).mockImplementationOnce(async () => {
      await gate;
      return SET as never;
    });
    const first = POST(req());
    await vi.waitFor(() => expect(generateWhyPatterns).toHaveBeenCalledTimes(1));
    const second = await POST(req());
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    release();
    expect((await first).status).toBe(200);
    expect(generateWhyPatterns).toHaveBeenCalledTimes(1);
    expect(storeWhyPatterns).toHaveBeenCalledTimes(1);
    expect(claim.keys[0]).toBe("co1|why_patterns:rep1");
  });
});
