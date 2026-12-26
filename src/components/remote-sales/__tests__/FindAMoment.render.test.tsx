// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FindAMoment } from "../FindAMoment";

/** Library → Find a moment (founder 2026-12-18): two questions, a Search button, the parts of calls. */
const M = (o: Record<string, unknown>) => ({ repName: "Aaron Lee", callLabel: "Pat", callStartedAt: "2026-12-10T10:00:00Z", skill: "Simple close", evidence: "Reserves the slot", grade: null, startMs: 123_000, endMs: 183_000, canOpenCall: false, clipOnly: true, preparing: false, trimmed: false, audioUrl: "https://signed/clip.mp3", sessionId: "s1", ...o });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const stub = (post: unknown, ok = true) =>
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) =>
    init?.method === "POST"
      ? { ok, json: async () => post }
      : { ok: true, json: async () => ({ people: [{ id: "aaron", name: "Aaron Lee", me: false }, { id: "me", name: "Me Rep", me: true }] }) }));

describe("FindAMoment", () => {
  it("asks the two questions and sends both with Search", async () => {
    stub({ topic: "Close", moments: [] });
    render(<FindAMoment />);
    expect(screen.getByLabelText(/What do you want to look up\? What are you struggling with\?/)).toBeTruthy();
    const who = screen.getByLabelText("Who do you want to look up?") as HTMLSelectElement;
    expect(await screen.findByRole("option", { name: "Aaron Lee" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Me Rep (me)" })).toBeTruthy();
    expect(who.value).toBe("everyone");
    fireEvent.change(screen.getByPlaceholderText(/closing, price objections/), { target: { value: "closing" } });
    fireEvent.change(who, { target: { value: "aaron" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText(/No scored call by Aaron Lee has a close moment yet/)).toBeTruthy();
    const post = (fetch as unknown as { mock: { calls: Array<[string, { method?: string; body?: string }?]> } }).mock.calls.find(([, i]) => i?.method === "POST");
    expect(JSON.parse(post![1]!.body!)).toEqual({ question: "closing", rep: "aaron" });
  });
  it("a teammate's moment plays just that part; my own says where to fast forward and links the call there", async () => {
    stub({ topic: "Close", moments: [M({}), M({ sessionId: "s2", repName: "Me Rep", canOpenCall: true, clipOnly: false, grade: "hit" })] });
    render(<FindAMoment />);
    fireEvent.change(screen.getByPlaceholderText(/closing, price objections/), { target: { value: "closing" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText(/Plays just this part/)).toBeTruthy();
    expect(screen.getByText(/Fast forward to 2:03/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Open the call at 2:03" });
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s2?t=123");
    expect(screen.getAllByRole("link", { name: /Open the call/ })).toHaveLength(1);
  });
  it("no scorecard skill: says which words work and where exact words are searched", async () => {
    stub({ topic: null, moments: [] });
    render(<FindAMoment />);
    fireEvent.change(screen.getByPlaceholderText(/closing, price objections/), { target: { value: "weather" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText(/try closing, objections/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Search calls" })).toBeTruthy();
  });
  it("an empty search over a capped window says older calls weren't searched (review 2026-12-20)", async () => {
    stub({ topic: "Close", moments: [], windowed: 300 });
    render(<FindAMoment />);
    fireEvent.change(screen.getByPlaceholderText(/closing, price objections/), { target: { value: "closing" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText(/None of the newest 300 scored calls has a close moment\. Older calls weren't searched/)).toBeTruthy();
  });
  it("a failed search says so", async () => {
    stub({ error: "Couldn't search right now. Try again." }, false);
    render(<FindAMoment />);
    fireEvent.change(screen.getByPlaceholderText(/closing, price objections/), { target: { value: "closing" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't search right now");
  });
});

describe("FindAMoment: the team's names fail to load", () => {
  it("says so instead of showing a team of nobody", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    render(<FindAMoment />);
    expect((await screen.findByRole("status")).textContent).toContain("Couldn't load your team's names");
  });
});

describe("FindAMoment — no answer (sweep 2026-12-26)", () => {
  for (const [what, post] of [
    ["the request never answered", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page with no sentence", async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError("html"); } })],
  ] as const) {
    it(`${what}: says the results did not come back, searching again is safe, and the question stays`, async () => {
      vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) =>
        init?.method === "POST" ? post() : Promise.resolve({ ok: true, json: async () => ({ people: [] }) })));
      render(<FindAMoment />);
      fireEvent.change(screen.getByPlaceholderText(/closing, price objections/), { target: { value: "closing" } });
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
      expect((await screen.findByRole("alert")).textContent).toBe("The server did not answer, so the results did not come back. Searching again is safe.");
      expect((screen.getByPlaceholderText(/closing, price objections/) as HTMLInputElement).value).toBe("closing");
    });
  }
});
