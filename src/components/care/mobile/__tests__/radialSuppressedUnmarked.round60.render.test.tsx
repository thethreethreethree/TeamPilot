// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { CareRadialHome, RESULT_FALLBACK, pickResultText } from "../CareRadialHome";

/**
 * Cross-exam round 60: the phone marked the Summarize sheet as a paid answer saved nowhere even when the route answered
 * with its control-window guidance line (suppressed) or the answer had no text and the sheet showed the stand-in line.
 * Neither is a paid answer, so neither may hold the automatic update; a real summary still does.
 */
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear(); });
const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

function serve(answer: unknown) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url === "/api/care/agent/conversations/a/summarize") return ok(answer);
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [{ id: "a", subject: "Order for Alpha", customer: { name: "Alpha" }, status: "open", priority: "normal" }] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [{ authorType: "customer", body: "Where is my order?" }] });
    return ok({});
  }));
}
async function summarize() {
  render(<CareRadialHome />);
  await screen.findByText("Tap the glowing center to begin.");
  fireEvent.click(screen.getByRole("button", { name: /Conversations — tap to activate/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Summarize" }));
}
const marked = () => document.querySelector('[data-unsent="result"]') !== null;
const GUIDANCE = "Summarize is in §3.4 control window — read the thread directly; the System will learn from the team's reads first.";

describe("phone Summarize: only a paid answer is marked (cross-exam round 60)", () => {
  it("the control-window guidance line is shown and not marked", async () => {
    serve({ suppressed: true, reason: "control", summary: GUIDANCE });
    await summarize();
    expect(await screen.findByText(GUIDANCE)).toBeTruthy();
    expect(marked()).toBe(false);
  });

  it("the stand-in line for an answer with no text is shown and not marked", async () => {
    serve({ somethingElse: "x" });
    await summarize();
    expect(await screen.findByText(RESULT_FALLBACK)).toBeTruthy();
    expect(pickResultText({ somethingElse: "x" })).toBe(RESULT_FALLBACK);
    expect(marked()).toBe(false);
  });

  it("a real summary is marked while it is shown, and not once the sheet closes", async () => {
    serve({ summary: "Alpha wants the order date." });
    await summarize();
    expect(await screen.findByText("Alpha wants the order date.")).toBeTruthy();
    expect(marked()).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    expect(marked()).toBe(false);
  });

  it("suppressed: false with a summary is still a paid answer", async () => {
    serve({ suppressed: false, summary: "Alpha wants the order date." });
    await summarize();
    expect(await screen.findByText("Alpha wants the order date.")).toBeTruthy();
    expect(marked()).toBe(true);
  });
});
