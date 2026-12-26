// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { OutageNotice, OUTAGE_RECHECK_MS } from "../OutageNotice";

/**
 * cx56 proofs for the outage line's Hide (review round 55: "Hide puts it away until the list of parts that are down
 * changes").
 *
 * P4 (finding F4): the list changes to nothing when the part comes back, but `hiddenFor` is never cleared, so when the same
 * part goes down again later in the session (the dashboard layout stays mounted all day) the new outage is never shown.
 * FAILS today.
 *
 * P5 (kills mutant U4, the key by count): hiding one down part must not hide a different single down part.
 */
const dbDown = { backend: { supabase: { reachable: false } }, capabilities: { llmReady: true, email: true, webhooks: true } };
const aiDown = { backend: { supabase: { reachable: true } }, capabilities: { llmReady: false, email: true, webhooks: true } };
const ok = { backend: { supabase: { reachable: true } }, capabilities: { llmReady: true, email: true, webhooks: true } };
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function serve(answers: unknown[]) {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  vi.stubGlobal("fetch", vi.fn(async () => {
    const body = answers.length > 1 ? answers.shift() : answers[0];
    return { ok: body === ok, status: body === ok ? 200 : 503, json: async () => body } as unknown as Response;
  }));
}
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(OUTAGE_RECHECK_MS); }); await settle(); };

describe("cx56: outage Hide", () => {
  it("P4: a part hidden, then back, then down again is shown again", async () => {
    serve([dbDown, ok, dbDown]);
    render(<OutageNotice />);
    await settle();
    expect(screen.getByRole("status").textContent).toContain("Sign-in and your data");
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await tick(); // back
    expect(screen.queryByRole("status")).toBeNull();
    await tick(); // down again, a new outage
    expect(screen.getByRole("status").textContent).toContain("Sign-in and your data");
  });

  it("P5: hiding one down part doesn't hide a different one", async () => {
    serve([dbDown, aiDown]);
    render(<OutageNotice />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await tick();
    expect(screen.getByRole("status").textContent).toContain("AI");
  });
});
