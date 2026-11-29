// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AiUsagePanel } from "../AiUsagePanel";

/** AI usage (0403): a month's features with counts; nothing recorded says so; a failure says so; non-admins see nothing. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
describe("AiUsagePanel", () => {
  it("shows each feature's counts and the month's total", async () => {
    answer({ from: "2026-09-01", months: [{ month: "2026-11", calls: 6, inputTokens: 1000, outputTokens: 200, audioMinutes: 1.5, features: [{ engine: "pitch_score", label: "Scoring calls", calls: 4, inputTokens: 1000, outputTokens: 200, audioMinutes: 0 }, { engine: "stt_batch", label: "Transcribing recordings", calls: 2, inputTokens: 0, outputTokens: 0, audioMinutes: 1.5 }] }] });
    render(<AiUsagePanel />);
    expect(await screen.findByText("Scoring calls")).toBeTruthy();
    expect(screen.getByText("Total")).toBeTruthy();
  });
  it("nothing recorded: says so", async () => {
    answer({ from: "2026-09-01", months: [] });
    render(<AiUsagePanel />);
    expect(await screen.findByText(/No AI use recorded since/)).toBeTruthy();
  });
  it("a failed load says so; not an admin shows nothing", async () => {
    answer({ error: "x" }, 500);
    render(<AiUsagePanel />);
    expect(await screen.findByText(/Couldn.t load AI usage/)).toBeTruthy();
    cleanup();
    answer({ error: "x" }, 403);
    const { container } = render(<AiUsagePanel />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});
