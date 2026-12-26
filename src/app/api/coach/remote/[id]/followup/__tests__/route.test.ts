import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/:id/followup — writes a follow-up email/text draft from the call (never sends it). Pinned:
 * phone/video only; a failed read stops BEFORE the paid AI call (2026-11-23); a draft that couldn't be stored is still
 * returned, marked stored: false.
 */
const st = vi.hoisted(() => ({
  session: null as null | Record<string, unknown>,
  lines: null as null | { lines: unknown[]; version: number },
  brief: { data: { next_steps: [{ text: "Send pricing" }] }, error: null } as { data: unknown; error: { message: string } | null },
  storeError: null as null | { message: string },
  briefEq: [] as unknown[][],
}));

// The run claim (sweep 2026-12-26), as a stand-in that holds a key while its run is going, as once_claims does.
const claims = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>() }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      claims.keys.push(a.key);
      if (claims.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claims.live.add(a.key);
      try {
        return await run("won");
      } finally {
        claims.live.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ loadLines: vi.fn(async () => st.lines), numberedTranscript: () => "[1] REP: hi" }));
vi.mock("@/lib/claude", () => ({ followUpDraftCoach: vi.fn() }));
const chain = (answer: unknown) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
  q.maybeSingle = async () => answer;
  q.insert = () => ({ select: () => ({ maybeSingle: async () => (st.storeError ? { data: null, error: st.storeError } : { data: { id: "d1", created_at: "2026-11-23" }, error: null }) }) });
  return q;
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q = chain(st.brief);
      if (t === "remote_call_briefs") q.eq = (...a: unknown[]) => (st.briefEq.push(a), q);
      return q;
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => chain({ data: { full_name: "Pat Rep" }, error: null }) }) }));

import { followUpDraftCoach } from "@/lib/claude";
// Review 2026-12-15: the call's day is the company's day, read for the call's start instant.
const dayCalls = vi.hoisted(() => [] as Date[]);
vi.mock("@/lib/coach/remote/revenue/daily", () => ({ companyToday: vi.fn(async (_db: unknown, _co: string, now: Date) => { dayCalls.push(now); return "2026-11-19"; }) }));

import { POST } from "../route";

const CALL = "11111111-1111-4111-8111-111111111111";
const post = () => POST(new Request("http://x", { method: "POST", body: JSON.stringify({ channel: "email" }) }) as never, { params: Promise.resolve({ id: CALL }) });
const ai = vi.mocked(followUpDraftCoach);

beforeEach(() => {
  vi.clearAllMocks();
  claims.keys = [];
  claims.live.clear();
  st.session = { id: CALL, context: "phone", companyId: "co1", agentId: "rep-1", clientLabel: "Pat", startedAt: "2026-11-20T10:00:00Z" };
  st.lines = { lines: [{}, {}, {}], version: 1 };
  st.brief = { data: { next_steps: [{ text: "Send pricing" }] }, error: null };
  st.storeError = null;
  st.briefEq = [];
  ai.mockResolvedValue({ text: JSON.stringify({ subject: "Next steps", body: "Hi Pat — as promised, pricing attached." }), suppressed: false } as never);
});

describe("follow-up drafts", () => {
  it("writes one from the call and its agreed next steps, and stores it", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(String(ai.mock.calls[0]![0].userMessage)).toContain("- Send pricing");
    expect(await res.json()).toMatchObject({ stored: true, draft: { id: "d1", channel: "email" } });
  });

  it("reads the next steps from the brief of the call's current transcript only (review 2026-12-21)", async () => {
    st.lines = { lines: [{}, {}, {}], version: 4 };
    expect((await post()).status).toBe(200);
    expect(st.briefEq).toContainEqual(["transcript_version", 4]);
  });

  it("is for phone and video calls only", async () => {
    st.session = { ...st.session, context: "in_person" };
    expect((await post()).status).toBe(400);
    expect(ai).not.toHaveBeenCalled();
  });

  it("a transcript that fails to read is 'try again' — not 'too little transcript' — and costs nothing", async () => {
    st.lines = null;
    const res = await post();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/try again/i);
    expect(ai).not.toHaveBeenCalled();
  });

  it("too little transcript is still its own answer, and costs nothing", async () => {
    st.lines = { lines: [{}], version: 1 };
    expect((await post()).status).toBe(422);
    expect(ai).not.toHaveBeenCalled();
  });

  it("next steps that fail to read stop the draft BEFORE the AI call (never 'none found' when there were some)", async () => {
    st.brief = { data: null, error: { message: "boom" } };
    expect((await post()).status).toBe(500);
    expect(ai).not.toHaveBeenCalled();
  });

  it("AI turned off for the company → 409, nothing stored", async () => {
    ai.mockResolvedValue({ text: "", suppressed: true } as never);
    expect((await post()).status).toBe(409);
  });

  it("a draft that couldn't be stored is still given to the rep, marked stored: false", async () => {
    st.storeError = { message: "boom" };
    const body = await (await post()).json();
    expect(body).toMatchObject({ stored: false, draft: { id: null, channel: "email" } });
    expect(body.draft.body).toMatch(/pricing attached/);
  });
});

describe("follow-up drafts — the call's day (review 2026-12-15)", () => {
  it("dates the call by the company's day, not the UTC date", async () => {
    expect((await post()).status).toBe(200);
    expect(String(ai.mock.calls[0]![0].userMessage)).toContain("call date: 2026-11-19");
    expect(dayCalls.at(-1)!.toISOString()).toBe("2026-11-20T10:00:00.000Z");
  });
});

describe("follow-up drafts — one paid run per call and channel at a time (sweep 2026-12-26)", () => {
  it("a second press while the first is still writing is a 409 building, and the AI is paid once", async () => {
    let finish: (v: unknown) => void = () => {};
    ai.mockImplementationOnce(() => new Promise((res) => (finish = res)) as never);
    const first = post();
    await vi.waitFor(() => expect(ai).toHaveBeenCalledTimes(1));
    const second = await post();
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    finish({ text: JSON.stringify({ subject: "Next steps", body: "Hi Pat — as promised, pricing attached." }), suppressed: false });
    expect((await first).status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(1);
    expect(claims.keys).toEqual([`followup:${CALL}:email`, `followup:${CALL}:email`]);
  });
  it("a press after the first has finished runs again (the claim is given back)", async () => {
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(2);
  });
});
