import { describe, it, expect, vi, beforeEach } from "vitest";

/** /[id]/custom-brief (F13.2, 0364): only a call the caller can open; only a live company template; the run's outcomes. */
const st = vi.hoisted(() => ({
  linesFail: false,
  session: { id: "11111111-1111-4111-8111-111111111111", agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", audioStartedAt: null, context: "phone", sessionKind: "sales" } as Record<string, unknown> | null,
  template: { id: "22222222-2222-4222-8222-222222222222", sections: [{ question: "Budget?", instructions: "" }], retired_at: null } as Record<string, unknown> | null,
  run: { answers: [{ question: "Budget?", answer: "Ten thousand.", seqs: [1] }], transcriptVersion: 2, createdAt: "x" } as unknown,
  version: 3,
  stored: [] as Array<{ transcript_version: number; answers: unknown; created_at: string }>,
  eqs: [] as Array<[string, unknown]>,
}));
// The run claim (review round 49): a stand-in for withAiRunClaim that holds a key while its run goes.
const claim = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>(), max: [] as number[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      claim.max.push(a.maxDurationSeconds);
      if (claim.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.live.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.live.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/coach/remote/followThrough", () => ({ loadLines: vi.fn(async () => (st.linesFail ? null : { lines: [], version: st.version })) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (k: string, v: unknown) => (st.eqs.push([k, v]), q);
      q.maybeSingle = async () => {
        const want = st.eqs.find(([k]) => k === "transcript_version")?.[1];
        return { data: st.stored.find((r) => r.transcript_version === want) ?? null, error: null };
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/briefTemplatesRun", async () => {
  const { trackerAnswer } = await import("@/lib/coach/remote/briefTemplates");
  return {
    runBriefTemplate: vi.fn(async () => st.run),
    // the current state of the call: the smart tracker t1 has NOT been read for this call yet
    loadTrackerHits: vi.fn(async () => Object.assign(new Map(), { unread: new Set(["t1"]) })),
    withTrackerAnswers: (answers: Array<{ question: string }>, sections: Array<{ question: string; instructions: string; trackerId?: string }>, hits: Map<string, never[]> & { unread?: Set<string> }) =>
      answers.map((a, k) => (sections[k]?.trackerId ? trackerAnswer(sections[k]!, [], [], !!hits.unread?.has(sections[k]!.trackerId!)) : a)),
  };
});
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: st.template, error: null });
      return q;
    },
  }),
}));
import { GET } from "../route";
import { runBriefTemplate } from "@/lib/coach/remote/briefTemplatesRun";
const ID = "11111111-1111-4111-8111-111111111111";
const TID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  st.linesFail = false;
  st.session = { id: ID, agentId: "rep1", startedAt: "2026-11-20T10:00:00Z", audioStartedAt: null, context: "phone", sessionKind: "sales" };
  st.template = { id: TID, sections: [{ question: "Budget?", instructions: "" }], retired_at: null };
  st.run = { answers: [{ question: "Budget?", answer: "Ten thousand.", seqs: [1] }], transcriptVersion: 2, createdAt: "x" };
  vi.mocked(runBriefTemplate).mockClear();
  claim.keys = [];
  claim.max = [];
  claim.live.clear();
});

import { NOT_HEARD, NOT_READ } from "@/lib/coach/remote/briefTemplates";

describe("cross-exam 81: GET serves stored tracker answers frozen", () => {
  it("a brief stored as 'wasn't heard' (run before the smart read started: no scan row = read) is re-derived on GET, not replayed", async () => {
    st.template = { id: "22222222-2222-4222-8222-222222222222", sections: [{ question: "Locked in?", instructions: "", trackerId: "t1" }], retired_at: null };
    st.stored = [{ transcript_version: 3, answers: [{ question: "Locked in?", answer: NOT_HEARD, seqs: [] }], created_at: "x" }];
    const r = await GET(new Request("http://t/api/coach/remote/11111111-1111-4111-8111-111111111111/custom-brief?templateId=22222222-2222-4222-8222-222222222222") as never, { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
    const j = await r.json();
    expect(j.brief.answers[0].answer).toBe(NOT_READ);
  });
});
