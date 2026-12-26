import { describe, it, expect, vi, beforeEach } from "vitest";
import { askRunKey } from "@/lib/coach/remote/askRunKey";
// The run claim (sweep 2026-12-25): the real withAiRunClaim over a stand-in once_claims store.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]>, staleMs: [] as number[] }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.held.has(c.key) ? "taken" : "won"),
  releaseOnce: async (_db: unknown, c: { key: string }) => void claims.calls.push(["release", c.key]),
  releaseStaleOnce: async (_db: unknown, _c: unknown, ms: number) => (claims.staleMs.push(ms), false),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("server-only", () => ({}));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
  claims.staleMs = [];
});

/**
 * POST /api/coach/sales-session/[id]/ask-coach — the coach answers the rep's question about the call.
 *
 * Locks the §3.4 honest-empty contract at the route (added 2026-08-08; the engine moved to askCoach.ts in RSS
 * Phase 6, whose own test locks the empty-answer → 502 decision): a 502 from the engine stays a 502, never
 * { answer: "" } 200; the suppressed path (the INTENDED no-answer) stays a 200 with answer:null; a real answer
 * carries its chat id and citations. Meetings never reach the engine.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/validate", () => ({ readBody: vi.fn(async () => ({ question: "how did the pricing part go?" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "c1") }));
vi.mock("@/lib/coach/remote/askCoach", () => ({ askCoach: vi.fn() }));
vi.mock("@/lib/data/salesCoach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/data/salesCoach")>();
  return { ...actual, getSession: vi.fn() };
});

import { createClient } from "@/lib/supabase/server";
import { askCoach } from "@/lib/coach/remote/askCoach";
import { getSession } from "@/lib/data/salesCoach";
import { POST } from "../ask-coach/route";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mock = (fn: unknown) => fn as any;
const call = () => POST({ headers: { get: () => null } } as never, { params: Promise.resolve({ id: "s1" }) });

beforeEach(() => {
  vi.clearAllMocks();
  mock(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } });
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "c1", sessionKind: "sales" });
});

describe("POST /ask-coach", () => {
  it("engine 502 (empty answer, not suppressed) → 502, never { answer: '' } 200", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mock(askCoach).mockResolvedValue({ ok: false, status: 502, error: "Ask-coach failed." });
    const res = await call();
    expect(res.status).toBe(502);
    expect((await res.json()).answer).toBeUndefined();
    spy.mockRestore();
  });

  it("a real answer → 200 with the answer, chat id and citations; asks about THIS call as the caller", async () => {
    mock(askCoach).mockResolvedValue({ ok: true, suppressed: false, chatId: "ch1", answer: "Lead with ROI [2].", citations: [{ ref: 2, sessionId: "s1", seq: 5, atMs: 4000 }] });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answer: "Lead with ROI [2].", chatId: "ch1", citations: [{ ref: 2, sessionId: "s1", seq: 5, atMs: 4000 }], saved: true });
    expect(mock(askCoach)).toHaveBeenCalledWith(expect.objectContaining({ sessionIds: ["s1"], userId: "u1", chatId: null }));
  });

  it("review round 61: an answer whose save failed still answers, with saved: false", async () => {
    mock(askCoach).mockResolvedValue({ ok: true, suppressed: false, chatId: "ch1", answer: "Lead with ROI.", citations: [], saved: false });
    expect(await (await call()).json()).toMatchObject({ answer: "Lead with ROI.", chatId: "ch1", saved: false });
  });

  it("suppressed → 200 { answer: null } (the intended no-answer, not a failure)", async () => {
    mock(askCoach).mockResolvedValue({ ok: true, suppressed: true, chatId: null, answer: null, citations: [] });
    const body = await (await call()).json();
    expect(body).toEqual({ answer: null, suppressed: true });
  });

  it("a meeting is refused before any engine runs", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "c1", sessionKind: "meeting" });
    expect((await call()).status).toBe(409);
    expect(mock(askCoach)).not.toHaveBeenCalled();
  });
});

describe("POST /ask-coach run claim (sweep 2026-12-25)", () => {
  it("allowed: holds the cross-call Ask's key for this call, question and chat, and gives it back", async () => {
    mock(askCoach).mockResolvedValue({ ok: true, suppressed: false, chatId: "ch1", answer: "Lead with ROI.", citations: [] });
    expect((await call()).status).toBe(200);
    const key = askRunKey("u1", { question: "how did the pricing part go?", sessionIds: ["s1"], chatId: null, deep: false });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    // The same question in another chat is another key.
    const { readBody } = await import("@/lib/api/validate");
    mock(readBody).mockResolvedValueOnce({ question: "how did the pricing part go?", chatId: "00000000-0000-4000-8000-0000000000c1" });
    await call();
    expect(claims.calls[2]![1]).toBe(askRunKey("u1", { question: "how did the pricing part go?", sessionIds: ["s1"], chatId: "00000000-0000-4000-8000-0000000000c1", deep: false }));
  });
  it("refused: a second tab asking the same while it answers gets the 409 busy answer, and nothing is paid for", async () => {
    const key = askRunKey("u1", { question: "how did the pricing part go?", sessionIds: ["s1"], chatId: null, deep: false });
    claims.held.add(key);
    const r = await call();
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(mock(askCoach)).not.toHaveBeenCalled();
    expect(claims.calls).toEqual([["claim", key]]);
  });
  it("a claim the cross-call Ask holds is cleared as stale only after that Ask's own window (review round 46)", async () => {
    // The cross-call Ask (maxDuration 120) holds the same key. Clearing by this route's shorter window let a press
    // 121 to 180 s into a still-running Ask clear its live claim and pay twice.
    mock(askCoach).mockResolvedValue({ ok: true, suppressed: false, chatId: "ch1", answer: "Lead with ROI.", citations: [] });
    await call();
    const { readFileSync } = await import("node:fs");
    const askMax = Number(readFileSync("src/app/api/coach/remote/ask/route.ts", "utf8").match(/export const maxDuration = (\d+);/)?.[1]);
    expect(askMax).toBeGreaterThan(0);
    expect(claims.staleMs).toEqual([(Math.max(askMax, 0) + 60) * 1000]);
  });
  it("released when the run fails; a meeting takes no claim", async () => {
    mock(askCoach).mockRejectedValueOnce(new Error("model down"));
    await expect(call()).rejects.toThrow("model down");
    expect(claims.calls.map((c) => c[0])).toEqual(["claim", "release"]);
    claims.calls = [];
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "c1", sessionKind: "meeting" });
    expect((await call()).status).toBe(409);
    expect(claims.calls).toEqual([]);
  });
});
