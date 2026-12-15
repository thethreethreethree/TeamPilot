import { describe, it, expect } from "vitest";
import { closeLoopRequests, type Hypothesis } from "../closeLoopRequests";

const H: Hypothesis = { title: "Reviews stall", kind: "operational_bottleneck", diagnosis: "Two reviewers hold every merge.", signalIds: ["s1", "s2"] };
const C = { action: "Add a third reviewer", reasoning: "x".repeat(40), expectedOutcome: "Merges within a day" };

type Call = { url: string; method: string; body: Record<string, unknown> };
function fake(replies: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fn = async (url: string, init: RequestInit) => {
    calls.push({ url, method: String(init.method), body: JSON.parse(String(init.body)) });
    const r = replies.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  return { calls, fn };
}

describe("closeLoopRequests", () => {
  it("saves a draft, surfaces it, then closes it; no targetStatus is sent", async () => {
    const f = fake([{ status: 200, body: { problemId: "p1" } }, { status: 200, body: { ok: true } }, { status: 200, body: { resolutionId: "r1" } }]);
    expect(await closeLoopRequests(f.fn, H, C, null)).toEqual({ ok: true, resolutionId: "r1" });
    expect(f.calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/problems", "PATCH /api/problems", "POST /api/diagnosis/close"]);
    expect(f.calls[0]!.body).toEqual({ title: H.title, kind: H.kind, diagnosis: H.diagnosis, signalIds: H.signalIds });
    expect(f.calls[1]!.body).toEqual({ id: "p1", status: "surfaced" });
    expect(f.calls[2]!.body).toEqual(expect.objectContaining({ problemId: "p1", action: C.action }));
  });

  it("a gate hold is said in the gate's words, nothing is closed, and the draft is kept", async () => {
    const f = fake([{ status: 200, body: { problemId: "p1" } }, { status: 422, body: { error: "Understanding Gate: 2 signals, needs 3", gateHold: true } }]);
    const r = await closeLoopRequests(f.fn, H, C, null);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/^Understanding Gate held: Understanding Gate: 2 signals, needs 3/);
    expect(r.draft?.id).toBe("p1");
    expect(f.calls).toHaveLength(2);
  });

  it("a retry with the same hypothesis reuses the draft instead of making another", async () => {
    const first = fake([{ status: 200, body: { problemId: "p1" } }, { status: 422, body: { error: "held", gateHold: true } }]);
    const held = await closeLoopRequests(first.fn, H, C, null);
    const draft = held.ok ? null : held.draft;
    const again = fake([{ status: 200, body: { ok: true } }, { status: 200, body: { resolutionId: "r1" } }]);
    expect(await closeLoopRequests(again.fn, H, C, draft)).toEqual({ ok: true, resolutionId: "r1" });
    expect(again.calls.map((c) => c.method + " " + c.url)).toEqual(["PATCH /api/problems", "POST /api/diagnosis/close"]);
  });

  it("an edited hypothesis is a new problem", async () => {
    const f = fake([{ status: 200, body: { problemId: "p2" } }, { status: 200, body: {} }, { status: 200, body: { resolutionId: "r2" } }]);
    await closeLoopRequests(f.fn, { ...H, title: "Reviews stall on Fridays" }, C, { key: "old", id: "p1" });
    expect(f.calls[0]!.url).toBe("/api/problems");
    expect(f.calls[0]!.method).toBe("POST");
    expect(f.calls[1]!.body).toEqual({ id: "p2", status: "surfaced" });
  });

  it("signals that failed to link keep the draft id for the retry", async () => {
    const f = fake([{ status: 500, body: { error: "The problem was saved as a draft, but its signals couldn't be linked.", problemId: "p1" } }]);
    const r = await closeLoopRequests(f.fn, H, C, null);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/saved as a draft/), draft: expect.objectContaining({ id: "p1" }) });
  });
});
