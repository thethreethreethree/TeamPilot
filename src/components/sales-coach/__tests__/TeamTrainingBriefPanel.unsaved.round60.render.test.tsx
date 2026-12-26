// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TeamTrainingBriefPanel } from "../TeamTrainingBriefPanel";

/**
 * Cross-exam round 60: a team brief built by a manager of part of the company is saved nowhere (the overnight cache is
 * company-wide only), and the route says saved: false when caching a company-wide one failed. Such a brief is marked
 * while shown, so the automatic update waits; a cached or saved brief is not.
 */
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear(); });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const BRIEF = { themes: [{ title: "Slow down the open", why: "Reps rush the first line." }], drill: { title: "", steps: [] }, repFocus: [] };
const OK = { ok: true, brief: BRIEF, dissectCount: 5, repCount: 2, periodLabel: "the last 7 days" };
const marked = () => document.querySelector('[data-unsent="result"]') !== null;
function serve(get: unknown, post: unknown) {
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => json(init?.method === "POST" ? post : get)));
}

describe("Team training brief: a brief saved nowhere is marked (cross-exam round 60)", () => {
  it("a manager of part of the company builds one: marked while shown", async () => {
    serve({ cached: null, scoped: true }, { ...OK, saved: false });
    render(<TeamTrainingBriefPanel />);
    expect(await screen.findByText(/It covers the reps on your team/)).toBeTruthy();
    expect(marked()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /^Build$/ }));
    expect(await screen.findByText("Slow down the open.")).toBeTruthy();
    expect(marked()).toBe(true);
  });

  it("a scoped manager is marked even from an older route that says nothing about saving", async () => {
    serve({ cached: null, scoped: true }, OK);
    render(<TeamTrainingBriefPanel />);
    await screen.findByText(/It covers the reps on your team/);
    fireEvent.click(screen.getByRole("button", { name: /^Build$/ }));
    expect(await screen.findByText("Slow down the open.")).toBeTruthy();
    expect(marked()).toBe(true);
  });

  it("a company-wide brief that was cached is not marked", async () => {
    serve({ cached: null }, OK);
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: /^Build$/ }));
    expect(await screen.findByText("Slow down the open.")).toBeTruthy();
    expect(marked()).toBe(false);
  });

  it("a company-wide brief whose caching failed is marked", async () => {
    serve({ cached: null }, { ...OK, saved: false });
    render(<TeamTrainingBriefPanel />);
    fireEvent.click(await screen.findByRole("button", { name: /^Build$/ }));
    expect(await screen.findByText("Slow down the open.")).toBeTruthy();
    expect(marked()).toBe(true);
  });

  it("the overnight brief shown on opening is not marked", async () => {
    serve({ cached: { result: OK, periodDays: 7, generatedAt: new Date().toISOString() } }, OK);
    render(<TeamTrainingBriefPanel />);
    expect(await screen.findByText("Slow down the open.")).toBeTruthy();
    expect(marked()).toBe(false);
  });

  it("an insufficient answer is not a brief, so not marked", async () => {
    serve({ cached: null, scoped: true }, { ok: false, reason: "insufficient", dissectCount: 0, periodLabel: "the last 7 days", saved: false });
    render(<TeamTrainingBriefPanel />);
    await screen.findByText(/It covers the reps on your team/);
    fireEvent.click(screen.getByRole("button", { name: /^Build$/ }));
    expect(await screen.findByText(/Not enough coached sessions/)).toBeTruthy();
    expect(marked()).toBe(false);
  });
});
