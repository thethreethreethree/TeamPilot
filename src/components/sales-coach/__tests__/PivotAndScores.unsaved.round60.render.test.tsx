// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { PivotAndScores } from "../PivotAndScores";

/**
 * Cross-exam round 60: a call's private scores are worked out fresh, a paid run saved nowhere, when the call has no After
 * Pitch, and a reload pays for them again. They are marked while shown, so the automatic update waits; scores read from
 * the saved After Pitch (the route says stored) are not. Each test uses its own call id: the cache is the module's.
 */
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear(); });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const serve = (body: unknown) => vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "POST" && String(u).endsWith("/summary-scores") ? json(body) : json({}))));
const SCORES = [{ key: "open", label: "Opening", display: "4/5", rationale: "Named the street." }];
const marked = () => document.querySelector('[data-unsent="result"]') !== null;

describe("PivotAndScores marks scores saved nowhere (cross-exam round 60)", () => {
  it("fresh scores are marked while shown", async () => {
    serve({ scores: SCORES, hasSignal: true });
    render(<PivotAndScores sessionId="fresh-60" pivot={null} />);
    expect(await screen.findByText("4/5")).toBeTruthy();
    expect(marked()).toBe(true);
  });

  it("scores from the saved After Pitch are not marked", async () => {
    serve({ scores: SCORES, hasSignal: true, stored: true });
    render(<PivotAndScores sessionId="stored-60" pivot={null} />);
    expect(await screen.findByText("4/5")).toBeTruthy();
    expect(marked()).toBe(false);
  });

  it("no scores to show is not marked", async () => {
    serve({ scores: [], hasSignal: false });
    render(<PivotAndScores sessionId="none-60" pivot={null} />);
    expect(await screen.findByText(/Not enough of your side of the call/)).toBeTruthy();
    expect(marked()).toBe(false);
  });
});
