import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * /api/coach/remote/:id/topic-sections (F11.11). Pinned: the call is opened through the caller's client (none → 404);
 * a stored split for the CURRENT transcript is returned without an AI read; a new one is run once and kept as an event
 * of the call's own company; a short transcript isn't split.
 */
const st = vi.hoisted(() => ({
  linesFail: false,
  session: { id: "s1", companyId: "co1", agentId: "r1", context: "phone", sessionKind: "sales", startedAt: "2026-11-27T10:00:00Z", audioStartedAt: null } as unknown,
  lines: Array.from({ length: 8 }, (_, i) => ({ seq: i + 1, speaker: "rep", text: "x", atMs: i * 1000 })),
  stored: null as unknown,
  inserted: [] as unknown[],
  aiCalls: 0,
  titles: [] as unknown[],
  titlesErr: null as unknown,
  ai: { text: JSON.stringify({ sections: [{ label: "Introductions", from: 1, to: 4 }, { label: "Pricing", from: 5, to: 8 }] }) } as { text: string; suppressed?: boolean },
}));
// The run claim (review round 49): a stand-in for withAiRunClaim that holds a key while its run goes.
const claim = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>(), max: [] as number[], onClaim: null as null | (() => void) }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      claim.max.push(a.maxDurationSeconds);
      if (claim.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.live.add(a.key);
      claim.onClaim?.();
      try {
        return await run("won");
      } finally {
        claim.live.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ loadLines: vi.fn(async () => (st.linesFail ? null : { lines: st.lines, version: 3 })), numberedTranscript: () => "T" }));
vi.mock("@/lib/claude", () => ({ topicSectionsCoach: vi.fn(async () => (st.aiCalls++, st.ai)) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => null)));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
const q = () => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
  b.maybeSingle = async () => ({ data: st.stored ? { payload: st.stored } : null, error: null });
  b.insert = async (row: unknown) => (st.inserted.push(row), { error: null });
  b.range = async (f: number) => ({ data: f > 0 ? [] : st.titles, error: st.titlesErr });
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: q }) }));
import { GET, POST } from "../route";
import { getSession } from "@/lib/data/salesCoach";
const P = { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) };
beforeEach(() => {
  st.linesFail = false;
  st.stored = null;
  st.inserted = [];
  st.aiCalls = 0;
  st.titles = [];
  st.titlesErr = null;
  claim.keys = [];
  claim.max = [];
  claim.live.clear();
  claim.onClaim = null;
});

describe("topic sections route", () => {
  it("a call the caller can't open is 404", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await GET(new NextRequest("http://x/api"), P)).status).toBe(404);
  });
  it("POST splits once and keeps it as an event of the call's company; a second POST returns the stored split, no AI", async () => {
    const r = await (await POST(new NextRequest("http://x/api", { method: "POST" }), P)).json();
    expect(r.sections.map((s: { label: string }) => s.label)).toEqual(["Introductions", "Pricing"]);
    expect(st.inserted[0]).toMatchObject({ company_id: "co1", kind: "coach.session_topic_sections", subject: "sales_session:11111111-1111-4111-8111-111111111111", payload: { transcript_version: 3 } });
    st.stored = (st.inserted[0] as { payload: unknown }).payload;
    const again = await (await POST(new NextRequest("http://x/api", { method: "POST" }), P)).json();
    expect(again.stored).toBe(true);
    expect(st.aiCalls).toBe(1);
  });
  it("an unusable AI answer stores nothing", async () => {
    st.ai = { text: "nope" };
    expect((await POST(new NextRequest("http://x/api", { method: "POST" }), P)).status).toBe(502);
    expect(st.inserted).toEqual([]);
    st.ai = { text: JSON.stringify({ sections: [{ label: "Introductions", from: 1, to: 4 }, { label: "Pricing", from: 5, to: 8 }] }) };
  });
  it("a failed transcript read is 'try again' on both reads, never 'no transcript' or 'too short' (review 2026-12-21)", async () => {
    st.linesFail = true;
    expect((await GET(new NextRequest("http://x/api"), P)).status).toBe(500);
    expect((await POST(new NextRequest("http://x/api", { method: "POST" }), P)).status).toBe(500);
    expect(st.aiCalls).toBe(0);
  });
  it("a transcript too short to split is refused", async () => {
    const keep = st.lines;
    st.lines = keep.slice(0, 3);
    expect((await POST(new NextRequest("http://x/api", { method: "POST" }), P)).status).toBe(409);
    st.lines = keep;
  });
  it("0484: a stored split shows the company's titles, the AI's label kept; a failed titles read shows the AI's and says so", async () => {
    st.stored = { sections: [{ label: "Pricing", fromSeq: 1, toSeq: 8, startMs: 0, endMs: 1, share: 1 }], transcript_version: 3, lines: 8, of: 8 };
    st.titles = [{ id: 1, ai_label: "pricing", title: "Commercials" }];
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j.sections[0]).toMatchObject({ label: "Commercials", aiLabel: "Pricing" });
    expect(j.canRename).toBe(false);
    st.titlesErr = { message: "boom" };
    const k = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(k.sections[0].label).toBe("Pricing");
    expect(k.titlesFailed).toBe(true);
  });
  it("review round 49: a split of this transcript version already going is a 409 building, and nothing is paid for; the first press runs", async () => {
    const key = "topic_sections:11111111-1111-4111-8111-111111111111:3";
    claim.live.add(key);
    const held = await POST(new NextRequest("http://x/api", { method: "POST" }), P);
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ building: true });
    expect(st.aiCalls).toBe(0);
    expect(st.inserted).toEqual([]);
    claim.live.clear();
    const first = await POST(new NextRequest("http://x/api", { method: "POST" }), P);
    expect(first.status).toBe(200);
    expect(st.aiCalls).toBe(1);
    expect(claim.keys).toEqual([key, key]);
    expect(claim.max).toEqual([60, 60]);
  });
  it("review round 49: a split stored as the hold was taken (the first press just finished) is answered as stored, not paid again", async () => {
    claim.onClaim = () => {
      st.stored = { sections: [{ label: "Pricing", fromSeq: 1, toSeq: 8, startMs: 0, endMs: 1, share: 1 }], transcript_version: 3, lines: 8, of: 8 };
    };
    const j = await (await POST(new NextRequest("http://x/api", { method: "POST" }), P)).json();
    expect(j.stored).toBe(true);
    expect(st.aiCalls).toBe(0);
  });
  it("review round 49: a split already stored is answered without taking the hold", async () => {
    st.stored = { sections: [{ label: "Pricing", fromSeq: 1, toSeq: 8, startMs: 0, endMs: 1, share: 1 }], transcript_version: 3, lines: 8, of: 8 };
    expect((await (await POST(new NextRequest("http://x/api", { method: "POST" }), P)).json()).stored).toBe(true);
    expect(claim.keys).toEqual([]);
  });
});
