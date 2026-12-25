import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Sweep 2026-12-26: a task draft is never saved until Save, so a second press while the first was still being written
 * found nothing and paid again. The route now holds a run claim: the same request while one runs gets the 409 busy answer.
 */
const st = vi.hoisted(() => ({ keys: [] as Array<{ key: string; max: number }>, held: new Set<string>(), spawn: vi.fn() }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number }, run: () => Promise<unknown>) => {
      st.keys.push({ key: a.key, max: a.maxDurationSeconds });
      if (st.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      st.held.add(a.key);
      try { return await run(); } finally { st.held.delete(a.key); }
    },
  };
});
vi.mock("@/lib/claude", () => ({ spawnTask: (...a: unknown[]) => st.spawn(...a) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "c1") }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } })) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

import { POST } from "../route";

const req = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as unknown as Parameters<typeof POST>[0];
const DRAFT = { title: "Call the vendor", description: "Ask about the delay.", steps: ["Find the number"] };
const BODY = { contextType: "decision", contextPayload: { decisionSituation: "The vendor is late on the Acme order." } };

beforeEach(() => { st.keys = []; st.held.clear(); st.spawn.mockReset(); });

describe("POST /api/tasks/spawn run claim", () => {
  it("a second press of the same draft while the first is still being written gets 409 and is not paid", async () => {
    let finish: (v: unknown) => void = () => {};
    st.spawn.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const first = POST(req(BODY));
    await vi.waitFor(() => expect(st.spawn).toHaveBeenCalledTimes(1));
    const second = await POST(req(BODY));
    expect(second.status).toBe(409);
    expect((await second.json()).building).toBe(true);
    expect(st.spawn).toHaveBeenCalledTimes(1);
    finish({ suppressed: false, text: JSON.stringify(DRAFT), provider: "p", model: "m" });
    expect((await first).status).toBe(200);
  });

  it("the key is ids and one hash, never the words, and the window is the route's own", async () => {
    st.spawn.mockResolvedValue({ suppressed: false, text: JSON.stringify(DRAFT), provider: "p", model: "m" });
    await POST(req(BODY));
    expect(st.keys[0]?.key).toMatch(/^task-spawn:u1:[0-9a-f]{64}$/);
    expect(st.keys[0]?.key).not.toContain("vendor");
    const max = Number(readFileSync("src/app/api/tasks/spawn/route.ts", "utf8").match(/export const maxDuration = (\d+);/)?.[1]);
    expect(st.keys[0]?.max).toBe(max);
  });

  it("a refinement is another run, never held by the first draft", async () => {
    st.spawn.mockResolvedValue({ suppressed: false, text: JSON.stringify(DRAFT), provider: "p", model: "m" });
    await POST(req(BODY));
    await POST(req({ ...BODY, previousTaskDraft: DRAFT, adjustmentPrompt: "Shorter" }));
    expect(new Set(st.keys.map((k) => k.key)).size).toBe(2);
  });

  it("two different changes asked of the same draft are two runs", async () => {
    st.spawn.mockResolvedValue({ suppressed: false, text: JSON.stringify(DRAFT), provider: "p", model: "m" });
    await POST(req({ ...BODY, previousTaskDraft: DRAFT, adjustmentPrompt: "Shorter" }));
    await POST(req({ ...BODY, previousTaskDraft: DRAFT, adjustmentPrompt: "Add a deadline" }));
    expect(new Set(st.keys.map((k) => k.key)).size).toBe(2);
  });

  it("no team refuses before any claim or paid call", async () => {
    const { getCurrentCompanyId } = await import("@/lib/supabase/auth-helpers");
    (getCurrentCompanyId as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    expect((await POST(req(BODY))).status).toBe(403);
    expect(st.keys).toEqual([]);
    expect(st.spawn).not.toHaveBeenCalled();
  });
});
