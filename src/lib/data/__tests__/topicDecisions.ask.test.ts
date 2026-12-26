import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(), supabaseEnabled: true }));
import { askTopicDecisionSystem } from "../topicDecisions";

/** What asking the System came to (sweep 2026-12-26): a row, a refusal in the route's words, a busy run, or a lost answer. */
afterEach(() => vi.unstubAllGlobals());
const answer = (r: Response | Error) => vi.stubGlobal("fetch", vi.fn(async () => { if (r instanceof Error) throw r; return r; }));
const json = (b: unknown, status: number) => new Response(JSON.stringify(b), { status });

describe("askTopicDecisionSystem", () => {
  it("no answer, a gateway's error with no sentence, or a 2xx cut off is lost (with what came back)", async () => {
    answer(new TypeError("Failed to fetch"));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "lost", status: null });
    answer(json({}, 502));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "lost", status: 502 });
    answer(new Response("<html>", { status: 504 }));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "lost", status: 504 });
    answer(new Response("{\"row\":", { status: 200 }));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "lost", status: 200 });
  });
  it("the busy answer is busy with its sentence; a refusal keeps the route's words; a row is a row", async () => {
    answer(json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "busy", sentence: "This is still being worked on. Check again in a minute." });
    answer(json({ error: "This dialogue is decided and frozen." }, 409));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "refused", error: "This dialogue is decided and frozen." });
    answer(json({ error: "The model is busy." }, 502));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "refused", error: "The model is busy." });
    answer(json({ suppressed: true }, 200));
    expect(await askTopicDecisionSystem("d1")).toEqual({ kind: "suppressed" });
    answer(json({ row: { id: "d1", company_id: "co1", topic_id: "t1", phase: "respond", system_response: { engagement: "e" } }, already: true }, 200));
    const out = await askTopicDecisionSystem("d1");
    expect(out.kind).toBe("row");
  });
});
