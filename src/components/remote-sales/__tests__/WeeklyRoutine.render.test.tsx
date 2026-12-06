// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { WeeklyRoutine } from "../WeeklyRoutine";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WeeklyRoutine", () => {
  it("shows each step with its count, and a failed source as 'couldn't check'", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("coaching-inbox")) return json({ items: [{ open: true }, { open: false }] });
      if (url.includes("disputes")) return json({ disputes: [] });
      if (url.includes("backfill")) return json({ error: "x" }, 500);
      return json({ assignments: [{ state: "overdue" }, { state: "due" }] });
    }));
    render(<WeeklyRoutine />);
    expect(await screen.findByText("1 rep is waiting for your feedback on a call.")).toBeTruthy();
    expect(screen.getByText("No open disputes.")).toBeTruthy();
    expect(screen.getByText("Couldn't check right now.")).toBeTruthy();
    expect(screen.getByText("1 assigned practice is past due.")).toBeTruthy();
    expect(screen.getByText("1 of 3 clear")).toBeTruthy();
  });
  it("counts only requests addressed to you, and a call being scored is not 'Every call is scored' (pre-Zoom review)", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("coaching-inbox")) return json({ items: [{ open: true, toYou: true }, { open: true, toYou: false }] });
      if (url.includes("disputes")) return json({ disputes: [] });
      if (url.includes("backfill")) return json({ unscored: 0, unscorable: 0, scoring: 1 });
      return json({ assignments: [] });
    }));
    render(<WeeklyRoutine />);
    expect(await screen.findByText("1 rep is waiting for your feedback on a call.")).toBeTruthy(); // not 2
    expect(screen.getByText("1 call is being scored now — check back in a few minutes.")).toBeTruthy();
    expect(screen.queryByText("Every call is scored.")).toBeNull();
  });
  it("renders nothing for a rep (every source says managers only)", async () => {
    const f = vi.fn(() => json({ error: "Managers only." }, 403));
    vi.stubGlobal("fetch", f);
    const { container } = render(<WeeklyRoutine />);
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(4));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe("");
  });
});

describe("WeeklyRoutine — one manager's team (2026-12-06)", () => {
  it("every count asks for the chosen team", async () => {
    const f = vi.fn((url: string) => {
      if (url.includes("coaching-inbox")) return json({ items: [] });
      if (url.includes("disputes")) return json({ disputes: [] });
      if (url.includes("backfill")) return json({ unscored: 0 });
      return json({ assignments: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<WeeklyRoutine team="m-2" />);
    await screen.findByText("No open disputes.");
    const urls = f.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => /coaching-inbox|disputes|backfill/.test(u)).every((u) => u.includes("team=m-2"))).toBe(true);
    expect(urls.find((u) => u.includes("assignments"))).toContain("team=1&of=m-2");
    expect(urls).toHaveLength(4);
  });
});
