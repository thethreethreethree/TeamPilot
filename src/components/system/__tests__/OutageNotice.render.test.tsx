// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { OutageNotice, OUTAGE_RECHECK_MS, outageLine } from "../OutageNotice";

/** Outage notice (Gong C-COM-12 2026-12-26): shown only for a part the status page calls down; a failed read shows nothing. */
const ok = { backend: { supabase: { reachable: true } }, capabilities: { llmReady: true, email: false, webhooks: false } };
let answers: Array<{ status: number; body: unknown } | "throw">;
const fetchMock = vi.fn(async () => {
  const a = answers.shift() ?? { status: 200, body: ok };
  if (a === "throw") throw new Error("offline");
  return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body } as Response;
});
const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => {});
};
const setVisible = async (v: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await flush();
};

beforeEach(() => {
  answers = [];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("OutageNotice", () => {
  it("shows nothing when nothing is down, and parts only not switched on are not an outage", async () => {
    render(<OutageNotice />);
    await flush();
    expect(fetchMock).toHaveBeenCalledWith("/api/health", { cache: "no-store" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names the down parts and links to /status, also on a 503 answer", async () => {
    answers = [{ status: 503, body: { backend: { supabase: { reachable: false } }, capabilities: { llmReady: false } } }];
    render(<OutageNotice />);
    await flush();
    const line = screen.getByRole("status");
    expect(line.textContent).toBe("Part of EloState is not working right now: Sign-in and your data; AI coaching. See statusHide");
    expect(screen.getByRole("link", { name: "See status" }).getAttribute("href")).toBe("/status");
  });

  it("a failed read shows nothing, and a later failed read clears a notice it can no longer confirm", async () => {
    answers = ["throw"];
    render(<OutageNotice />);
    await flush();
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0 + 1_000_000);
    answers = [{ status: 200, body: { backend: { supabase: { reachable: false } }, capabilities: { llmReady: true } } }, { status: 500, body: null }];
    render(<OutageNotice />);
    await flush();
    expect(screen.getByRole("status").textContent).toContain("not working right now: Sign-in and your data.");
    vi.setSystemTime(1_000_000 + OUTAGE_RECHECK_MS);
    await setVisible("visible");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reads again when the tab comes back, at most every five minutes, and not while hidden", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(5_000_000);
    render(<OutageNotice />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(5_000_000 + OUTAGE_RECHECK_MS - 1);
    await setVisible("visible");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(5_000_000 + OUTAGE_RECHECK_MS);
    await setVisible("hidden");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answers = [{ status: 200, body: { backend: { supabase: { reachable: true } }, capabilities: { llmReady: false } } }];
    await setVisible("visible");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toContain("Part of EloState is not working right now: AI coaching.");
  });

  it("outageLine keeps the status page names and separates them with semicolons", () => {
    const p = (name: string) => ({ name, state: "down" as const, note: "" });
    expect(outageLine([p("A"), p("B and C"), p("D")])).toBe("Part of EloState is not working right now: A; B and C; D.");
  });
});
