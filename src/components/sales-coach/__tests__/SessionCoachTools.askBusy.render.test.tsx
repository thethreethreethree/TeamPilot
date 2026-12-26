// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";
import { BUSY_RUN_NONE, BUSY_RUN_UNREAD } from "@/lib/http/lostAnswer";

/**
 * Ask coach on a call while another tab is answering the same question (sweep 2026-12-25). The route holds a run claim
 * and answers 409 with `building: true`; nothing was paid for, and the other run will save its answer. The screen says
 * the route's sentence behind a read-only Check again, holds that question, shows the saved answer once it lands, and
 * says plainly when nothing new was saved after the route's time. Never a second paid press from the busy answer.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const BUSY = "This is still being worked on. Check again in a minute.";
const Q = "Why did they stall?";
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const askButton = () => screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement;
const turn = (role: "user" | "coach", content: string) => ({ role, content, citations: [] });
const paid = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).includes("/ask-coach")).length;

async function askWhileBusy(read: () => Response | Promise<Response>) {
  const f = vi.fn(async (url: string) => {
    if (String(url).includes("/ask-coach")) return ok({ error: BUSY, building: true }, 409);
    if (String(url).includes("/api/coach/remote/ask")) return read();
    return ok({});
  });
  vi.stubGlobal("fetch", f);
  render(<SessionCoachTools sessionId="s1" />);
  fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
  await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("/api/coach/remote/ask"))).toBe(true));
  await act(async () => {});
  fireEvent.change(box(), { target: { value: Q } });
  fireEvent.click(askButton());
  return f;
}

describe("Ask coach: a question another tab is still answering", () => {
  it("held behind the route's sentence and a Check again; the saved answer is shown when it lands, with one paid press", async () => {
    let chats: unknown[] = [];
    const f = await askWhileBusy(() => ok({ available: true, chats }));
    const line = (await screen.findByText(BUSY)).closest('[role="status"]') as HTMLElement;
    expect(line).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(askButton().disabled).toBe(true);
    expect(box().value).toBe(Q);
    chats = [{ id: "c1", title: Q, sessionIds: ["s1"], turns: [turn("user", Q), turn("coach", "They stalled on price.")] }];
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/They stalled on price\./)).toBeTruthy();
    expect(screen.queryByText(BUSY)).toBeNull();
    expect(paid(f)).toBe(1);
  });
  it("after the cross-call Ask's time, a read that shows nothing says so plainly and frees the question", async () => {
    const f = await askWhileBusy(() => ok({ available: true, chats: [] }));
    const line = (await screen.findByText(BUSY)).closest('[role="status"]') as HTMLElement;
    // The busy run may be the cross-call Ask, which holds the same key for 120 s (sweep 2026-12-26): still held at 80 s.
    vi.setSystemTime(Date.now() + 80_000);
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await act(async () => {});
    expect(screen.queryByText(BUSY_RUN_NONE)).toBeNull();
    expect(askButton().disabled).toBe(true);
    const held = screen.getByRole("status");
    expect(held.textContent).toContain("Nothing new yet.");
    vi.setSystemTime(Date.now() + 60_000);
    fireEvent.click(within(held).getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(BUSY_RUN_NONE)).closest('[role="alert"]')).toBeTruthy();
    await waitFor(() => expect(askButton().disabled).toBe(false));
    expect(paid(f)).toBe(1);
  });
  it("a read of the saved chats that fails keeps it held behind a Try again that only reads", async () => {
    const f = await askWhileBusy(() => ok({}, 500));
    expect((await screen.findByText(BUSY_RUN_UNREAD)).closest('[role="alert"]')).toBeTruthy();
    expect(askButton().disabled).toBe(true);
    expect(paid(f)).toBe(1);
  });
  it("the holder window is the cross-call Ask's own maxDuration", async () => {
    const { readFileSync } = await import("node:fs");
    const view = readFileSync("src/components/sales-coach/SessionCoachTools.tsx", "utf8");
    const ask = readFileSync("src/app/api/coach/remote/ask/route.ts", "utf8");
    expect(Number(view.match(/const ASK_HOLDER_MAX_S = (\d+);/)?.[1])).toBe(Number(ask.match(/export const maxDuration = (\d+);/)?.[1]));
  });
});
