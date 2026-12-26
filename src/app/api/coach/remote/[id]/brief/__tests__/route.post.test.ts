import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/:id/brief — Prepare it now (sweep 2026-12-26). Pinned: the paid brief run holds the call's run
 * claim, so a second press while the first is still briefing is a 409 `building` and the brief is paid for once; a brief
 * already stored for the current transcript is answered as it is, with no claim and no run.
 */
type A = { data: unknown; error: { message: string; code?: string } | null };
const st = vi.hoisted(() => ({ session: null as null | Record<string, unknown>, answers: {} as Record<string, A>, keys: [] as string[], live: new Set<string>(), holder: [] as unknown[] }));

vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; holderMaxSeconds?: number }, run: (c: string) => Promise<unknown>) => {
      st.keys.push(a.key);
      st.holder.push(a.holderMaxSeconds);
      if (st.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      st.live.add(a.key);
      try {
        return await run("won");
      } finally {
        st.live.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/currentBriefs", () => ({ currentTranscriptVersions: vi.fn(async (_db: unknown, ids: string[]) => new Map(ids.map((i) => [i, 2]))) }));
vi.mock("@/lib/coach/remote/callBrief", () => ({ runCallBrief: vi.fn(), briefFromRow: (r: { id: string }) => ({ id: r.id }) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => st.answers[table] ?? { data: null, error: null };
      return q;
    },
  }),
}));

import { runCallBrief } from "@/lib/coach/remote/callBrief";
import { POST } from "../route";

const CALL = "11111111-1111-4111-8111-111111111111";
const post = () => POST(new Request("http://x", { method: "POST" }) as never, { params: Promise.resolve({ id: CALL }) });
const paid = vi.mocked(runCallBrief);

beforeEach(() => {
  vi.clearAllMocks();
  st.keys = [];
  st.holder = [];
  st.live.clear();
  st.session = { id: CALL, context: "video", agentId: "rep-1", companyId: "co1", clientLabel: "Pat" };
  st.answers = { remote_call_briefs: { data: null, error: null } };
});

describe("Prepare it now — one paid brief run per call at a time (sweep 2026-12-26)", () => {
  it("a second press while the first is still briefing is a 409 building, and the brief is paid for once", async () => {
    let finish: (v: string | null) => void = () => {};
    paid.mockImplementationOnce(() => new Promise<string | null>((res) => (finish = res)));
    const first = post();
    await vi.waitFor(() => expect(paid).toHaveBeenCalledTimes(1));
    const second = await post();
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    st.answers.remote_call_briefs = { data: { id: "b1" }, error: null };
    finish("b1");
    const done = await first;
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ brief: { id: "b1" } });
    expect(paid).toHaveBeenCalledTimes(1);
    expect(st.keys).toEqual([`call_brief:${CALL}`, `call_brief:${CALL}`]);
    // The post-call generation holds the same key for up to its own window, so a stale claim is judged by that window.
    expect(st.holder[0]).toBe(300);
  });

  it("a brief already stored for the current transcript is answered as it is: no claim, nothing paid", async () => {
    st.answers.remote_call_briefs = { data: { id: "b1" }, error: null };
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ brief: { id: "b1" } });
    expect(paid).not.toHaveBeenCalled();
    expect(st.keys).toEqual([]);
  });

  it("a run that could not brief the call says so (422), and the claim is given back for the next press", async () => {
    paid.mockResolvedValueOnce(null);
    expect((await post()).status).toBe(422);
    expect(st.live.size).toBe(0);
  });
});
