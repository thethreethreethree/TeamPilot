import { describe, it, expect, vi } from "vitest";
import { sseRunAnswer, SseRunCutOff, SSE_RUN_FAILED } from "../sseRun";
import { sseResponse } from "@/test/sse";

/**
 * A streamed paid run read to its end for usePaidRunHold (sweep 2026-12-26): done is the answer, an error event is a
 * refusal in the route's words, and a stream cut off is no answer at all (thrown), because a streamed 200 starts before
 * the run, so it does not say the run has finished.
 */
describe("sseRunAnswer", () => {
  it("hands each delta over and answers done's fields with a 200", async () => {
    const deltas: string[] = [];
    const res = await sseRunAnswer(sseResponse([["delta", { text: "Hel" }], ["delta", { text: "lo" }], ["done", { parsed: { a: 1 } }]]), { delta: (t) => deltas.push(t) });
    expect(deltas).toEqual(["Hel", "lo"]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ parsed: { a: 1 } });
  });

  it("a gate before done answers suppressed with the reason", async () => {
    const res = await sseRunAnswer(sseResponse([["gate", { suppressed: true, reason: "control window" }], ["done", {}]]));
    expect(await res.json()).toEqual({ suppressed: true, reason: "control window" });
  });

  it("an error event is a 502 with the route's sentence, or a plain one when it gave none", async () => {
    const said = await sseRunAnswer(sseResponse([["delta", { text: "x" }], ["error", { error: "The AI is busy." }]]));
    expect(said.status).toBe(502);
    expect(await said.json()).toEqual({ error: "The AI is busy." });
    const bare = await sseRunAnswer(sseResponse([["error", {}]]));
    expect(await bare.json()).toEqual({ error: SSE_RUN_FAILED });
  });

  it("a stream that ends with no done or error, or drops, is thrown like no answer", async () => {
    // Both as SseRunCutOff, which usePaidRunHold holds until the run claim goes stale (review round 48).
    await expect(sseRunAnswer(sseResponse([["delta", { text: "part" }]]))).rejects.toBeInstanceOf(SseRunCutOff);
    await expect(sseRunAnswer(sseResponse([["delta", { text: "part" }]], { cut: true }))).rejects.toBeInstanceOf(SseRunCutOff);
    await expect(sseRunAnswer(sseResponse([["delta", { text: "part" }]]))).rejects.toThrow(/cut off/);
  });

  it("anything that is not a stream is passed on as it came", async () => {
    const busy = new Response(JSON.stringify({ error: "busy", building: true }), { status: 409, headers: { "Content-Type": "application/json" } });
    expect(await sseRunAnswer(busy)).toBe(busy);
    const page = new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } });
    expect(await sseRunAnswer(page)).toBe(page);
    const delta = vi.fn();
    await sseRunAnswer(new Response("{}", { status: 500 }), { delta });
    expect(delta).not.toHaveBeenCalled();
  });
});
