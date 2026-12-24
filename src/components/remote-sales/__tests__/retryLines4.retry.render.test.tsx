// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { DealBrief } from "../DealBrief";
import { AccountWhitespace } from "../AccountWhitespace";
import { EngageDealAsk } from "../EngageDealAsk";
import { EngageBriefAside } from "../EngageBriefAside";

/**
 * Four reads whose failure was a dead end (the brief replaced its panel with a sentence; the step decisions and the
 * whitespace said nothing could be done; the Engage asides pointed away to the deal) now carry Try again (2026-12-24).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const BRIEF = { standing: "Waiting on the CFO.", happened: [], risks: [], next: [{ text: "Send the pricing sheet.", cites: [] }] };
const STEPS_LINE = /Couldn't read what was decided on these steps/;

describe("DealBrief: Try again", () => {
  it("a failed brief read offers Try again, which reads the brief", async () => {
    let ok = false;
    vi.stubGlobal("fetch", vi.fn(async () => (ok ? json({ available: true, brief: BRIEF, briefId: 7, steps: {}, stale: false }) : json({}, 500))));
    render(<DealBrief dealId="d1" addTodo={async () => "t1"} />);
    expect(await screen.findByText("Couldn't load this deal's brief.")).toBeTruthy();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Waiting on the CFO.")).toBeTruthy();
    expect(screen.queryByText(/Couldn't load this deal's brief/)).toBeNull();
  });
  it("unread step decisions offer Try again, which reads them and brings back Add as to-do", async () => {
    let steps: Record<number, unknown> | null = null;
    vi.stubGlobal("fetch", vi.fn(async () => json({ available: true, brief: BRIEF, briefId: 7, steps, stale: false })));
    render(<DealBrief dealId="d1" addTodo={async () => "t1"} />);
    expect(await screen.findByText(STEPS_LINE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add as to-do/ })).toBeNull();
    steps = {};
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Add as to-do/ })).toBeTruthy();
    expect(screen.queryByText(STEPS_LINE)).toBeNull();
  });
  it("a retry that a fresh brief replaced says nothing about failing; one that failed says so", async () => {
    let release: (r: Response) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ brief: BRIEF, briefId: 8 });
      n += 1;
      if (n === 2) return new Promise<Response>((r) => { release = r; });
      return json({ available: true, brief: BRIEF, briefId: 7, steps: null, stale: true });
    }));
    render(<DealBrief dealId="d1" addTodo={async () => "t1"} />);
    await screen.findByText(STEPS_LINE);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Trying…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Write a fresh brief/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Write a fresh brief/ })).toBeNull());
    release(json({ available: true, brief: BRIEF, briefId: 7, steps: null, stale: true }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/It still did not load/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
  });
});

describe("DealBrief: a retry replaced while its answer is still being read", () => {
  it("goes back to Try again instead of claiming it failed", async () => {
    let release: (b: unknown) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ brief: BRIEF, briefId: 8 });
      n += 1;
      if (n === 2) return { ok: true, status: 200, json: () => new Promise((r) => { release = r; }) } as unknown as Response;
      return json({ available: true, brief: BRIEF, briefId: 7, steps: null, stale: true });
    }));
    render(<DealBrief dealId="d1" addTodo={async () => "t1"} />);
    await screen.findByText(STEPS_LINE);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Trying…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Write a fresh brief/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Write a fresh brief/ })).toBeNull());
    release({ available: true, brief: BRIEF, briefId: 7, steps: null, stale: true });
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/It still did not load/)).toBeNull();
  });
});

describe("AccountWhitespace: Try again", () => {
  it("reads the product lines once more", async () => {
    let ok = false;
    const f = vi.fn(async () => (ok ? json({ bought: [], open: [], tried: [], untried: ["Mobile"], unlabelled: 0, catalog: 1 }) : json({}, 500)));
    vi.stubGlobal("fetch", f);
    render(<AccountWhitespace accountId="a1" />);
    expect(await screen.findByText("Couldn't read this account's product lines.")).toBeTruthy();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Mobile")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("Engage asides: Try again keeps the link and reads in place", () => {
  it("Ask about this deal reads the deal's calls once more", async () => {
    let ok = false;
    const f = vi.fn(async (u: string) => {
      if (String(u).startsWith("/api/coach/remote/on-demand-agents")) return json({ agents: [] });
      return ok ? json({ calls: [] }) : json({}, 500);
    });
    vi.stubGlobal("fetch", f);
    render(<EngageDealAsk prospectId="p1" dealName="Acme" />);
    expect(await screen.findByText(/Couldn't read this deal's calls/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Acme" })).toBeTruthy();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No calls on/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("Call brief reads the deal brief once more", async () => {
    let ok = false;
    vi.stubGlobal("fetch", vi.fn(async () => (ok ? json({ available: false, brief: null }) : json({}, 500))));
    render(<EngageBriefAside prospectId="p1" dealName="Acme" />);
    expect(await screen.findByText(/Couldn't read this deal's brief/)).toBeTruthy();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No brief on/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
