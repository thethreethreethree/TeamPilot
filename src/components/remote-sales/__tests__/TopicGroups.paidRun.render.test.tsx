// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { TopicGroups } from "../TopicGroups";

/**
 * Sweep 2026-12-26: Suggest groups is a paid AI run that is never saved. A lost answer said "Couldn't get suggestions. Try
 * again." and a second press paid again while the first was still being written. Now a lost answer, or the route's 409
 * busy answer, holds Suggest with a role="status" line until the route's minute plus the margin has passed, then frees
 * it with one role="alert" sentence; a refusal with a sentence is said with role="alert"; a renamed suggestion stays.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const WHAT = "The set of suggested groups";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const FIRST = { offered: 5, suggestions: [{ name: "Price", members: ["pricing", "monthly price"], counts: [54, 10] }] };
/** The first press answers FIRST; every later press is `post`. */
function serve(post: () => Promise<Response>, firstOk = false) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).endsWith("/suggest")) {
      paid.push(init?.body);
      return firstOk && paid.length === 1 ? json(FIRST) : post();
    }
    return json({ canManage: true, groups: [] });
  }));
  return paid;
}
const suggest = () => screen.findByRole("button", { name: /Suggest groups/ }) as Promise<HTMLButtonElement>;

describe("TopicGroups: suggestions whose answer was lost", () => {
  it("no answer holds Suggest with a status line until the route's minute plus the margin, then frees it with one alert; a renamed suggestion stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); }, true);
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await suggest());
    fireEvent.change(await screen.findByDisplayValue("Price"), { target: { value: "Price and bills" } });
    fireEvent.click(await suggest());
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(async () => expect((await suggest()).disabled).toBe(true));
    fireEvent.click(await suggest());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect((await suggest()).disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect((await suggest()).disabled).toBe(false);
    expect(paid).toHaveLength(2);
    expect(screen.getByDisplayValue("Price and bills")).toBeTruthy();
    expect(screen.queryByText("Couldn't get suggestions. Try again.")).toBeNull();
  });
  it("a gateway's error with no sentence holds it the same way; a typed group name stays", async () => {
    serve(async () => json({}, 502));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: /Make a group/ }));
    fireEvent.change(await screen.findByLabelText("Group name"), { target: { value: "Billing" } });
    fireEvent.click(await suggest());
    expect(await screen.findByText(heldRunLine({ busy: false }, WHAT))).toBeTruthy();
    expect((await suggest()).disabled).toBe(true);
    expect((screen.getByLabelText("Group name") as HTMLInputElement).value).toBe("Billing");
  });
  it("the route's busy answer holds it with the busy line, and pays for nothing more", async () => {
    const paid = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await suggest());
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT))).getAttribute("role")).toBe("status");
    expect((await suggest()).disabled).toBe(true);
    fireEvent.click(await suggest());
    expect(paid).toHaveLength(1);
  });
  it("a refusal with a sentence is said as an alert, and Suggest is free", async () => {
    serve(async () => json({ error: "The suggestions came back unreadable. Try again." }, 502));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    fireEvent.click(await suggest());
    expect((await screen.findByText("The suggestions came back unreadable. Try again.")).getAttribute("role")).toBe("alert");
    await waitFor(async () => expect((await suggest()).disabled).toBe(false));
    expect(screen.queryByText(heldRunLine({ busy: false }, WHAT))).toBeNull();
  });
});
