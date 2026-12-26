// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";

/**
 * 2026-12-24 sweep: a saved dissect that could not be read said to refresh, and earlier questions that could not be
 * read had nothing to press. Each now has Try again, which reads the stored copy again (no run, no cost). Running a
 * dissect while a read is on its way keeps the fresh run.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const bad = () => new Response("{}", { status: 503 });
const view = (overall: string) => ({ dissect: { hasSignal: true, strengths: [], growthAreas: [], standoutStrategy: null, overall } });
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
const posts = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").length;

describe("SessionCoachTools stored reads offer Try again", () => {
  it("a saved dissect that failed to load reads again and shows, without running one", async () => {
    let readOk = false;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return ok(view("Paid run."));
      if (String(url).includes("/dissect")) return readOk ? ok(view("Stored dissect.")) : bad();
      return ok({ available: true, chats: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    const line = await lineOf(/Couldn.t load this call.s saved dissect/);
    expect(line.textContent).not.toMatch(/Refresh/);
    readOk = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Stored dissect\./)).toBeTruthy();
    expect(posts(f)).toBe(0);
  });

  it("a retry that finds no saved dissect clears the failure and offers a first run", async () => {
    let readOk = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/dissect")) return readOk ? ok({ dissect: null }) : bad();
      return ok({ available: true, chats: [] });
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    const line = await lineOf(/Couldn.t load this call.s saved dissect/);
    readOk = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Run a dissect once the conversation/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this call.s saved dissect/)).toBeNull();
  });

  it("a read still on its way when a dissect is run does not replace the fresh run", async () => {
    let reads = 0;
    let release: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/dissect") && init?.method === "POST") return ok(view("Fresh run."));
      if (String(url).includes("/dissect")) {
        reads += 1;
        if (reads === 1) return bad();
        return new Promise<Response>((res) => { release = res; });
      }
      return ok({ available: true, chats: [] });
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Dissect" }));
    const line = await lineOf(/Couldn.t load this call.s saved dissect/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    const runs = screen.getAllByRole("button", { name: "Dissect" });
    fireEvent.click(runs[runs.length - 1]!);
    expect(await screen.findByText(/Fresh run\./)).toBeTruthy();
    await act(async () => { release(ok(view("Old stored."))); });
    expect(screen.queryByText(/Old stored\./)).toBeNull();
    expect(screen.getByText(/Fresh run\./)).toBeTruthy();
  });

  it("earlier questions that failed to load read again and are listed", async () => {
    let readOk = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/api/coach/remote/ask")) return readOk ? ok({ available: true, chats: [{ id: "c1", title: "Why did they stall?", turns: [] }] }) : bad();
      return ok({});
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    const line = await lineOf(/Couldn.t load your earlier questions/);
    readOk = true;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Why did they stall?" })).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your earlier questions/)).toBeNull();
  });
});
