// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { SuggestedTodos } from "../SuggestedTodos";
import type { Suggestion } from "@/lib/coach/remote/revenue/suggestedTodos";

/**
 * An accepted suggestion goes away, so a second press cannot make a second to-do; a lost answer says the to-do may
 * exist, reads the list again and leaves the card for the rep to judge (2026-12-24).
 */
const S = (o: Partial<Suggestion> = {}): Suggestion => ({ key: "book_meeting:p1:2026-12-10", kind: "book_meeting", prospectId: "p1", dealName: "Acme", title: "Book the next meeting with Acme", why: "No meeting booked since the Dec 10 call.", callDay: "2026-12-10", expires: "2026-12-17", ...o });
const NO_ANSWER = /The server did not answer, so the to-do may have been added/;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SuggestedTodos after Add", () => {
  it("an accepted suggestion leaves the list, and stays gone when Today is read again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }))));
    const onAdded = vi.fn();
    // Today read again still suggests booking (no call is booked yet): the card must not come back.
    const { rerender } = render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    rerender(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={onAdded} />);
    expect(screen.queryByText("Book the next meeting with Acme")).toBeNull();
  });

  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page", () => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502 }))],
    // The copy of the rule here left out a timeout; the shared one counts it.
    ["a timeout", () => Promise.resolve(new Response("", { status: 408 }))],
  ] as const)("%s: says the to-do may have been added, reads Today again, and keeps the card", async (_name, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    const onAdded = vi.fn();
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(NO_ANSWER);
    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Book the next meeting with Acme")).toBeTruthy();
  });

  // Round 36: the card kept "Add as to-do" after no answer, so one more press made a second to-do.
  it("after no answer the button says Add again anyway, and a press is sent and answered", async () => {
    let n = 0;
    const fetchMock = vi.fn(async () => (n++ === 0 ? Promise.reject(new TypeError("Failed to fetch")) : new Response(JSON.stringify({ ok: true }))));
    vi.stubGlobal("fetch", fetchMock);
    const onAdded = vi.fn();
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The server did not answer, so the to-do may have been added. Check the deal's to-dos first: adding again makes a second one.");
    fireEvent.click(await screen.findByRole("button", { name: "Add again anyway" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("Book the next meeting with Acme")).toBeNull());
  });

  it("the anyway label belongs to the card that got no answer, not the others", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    render(<SuggestedTodos suggestions={[S(), S({ key: "follow_up:p2:2026-12-10", prospectId: "p2", title: "Follow up with Beta" })]} today="2026-12-12" onAdded={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add as to-do" })[0]!);
    expect(await screen.findByRole("button", { name: "Add again anyway" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add as to-do" })).toHaveLength(1);
  });

  it.each([
    ["a 5xx with a sentence", 500, { error: "Couldn't save the to-do." }, /Couldn't save the to-do\./],
    ["a bare 4xx", 429, null, /Couldn't add that to-do/],
  ] as const)("%s is said as a refusal, without reading Today again", async (_name, status, body, sentence) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body ? JSON.stringify(body) : "<html>Too many</html>", { status })));
    const onAdded = vi.fn();
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={onAdded} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(sentence);
    expect(alert.textContent).not.toMatch(NO_ANSWER);
    expect(onAdded).not.toHaveBeenCalled();
    expect(screen.getByText("Book the next meeting with Acme")).toBeTruthy();
  });

  // Cross-exam round 37, D5: an answered press on another card cleared the first card's "Add again anyway".
  it("an answered add on another card keeps the first card's Add again anyway, with its own reason", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (n++ === 0 ? Promise.reject(new TypeError("Failed to fetch")) : new Response(JSON.stringify({ ok: true })))));
    render(<SuggestedTodos suggestions={[S(), S({ key: "follow_up:p2:2026-12-10", prospectId: "p2", title: "Follow up with Beta" })]} today="2026-12-12" onAdded={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add as to-do" })[0]!);
    await screen.findByRole("button", { name: "Add again anyway" });
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    await waitFor(() => expect(screen.queryByText("Follow up with Beta")).toBeNull());
    expect(screen.getByRole("button", { name: "Add again anyway" })).toBeTruthy();
    expect(screen.getByText("This to-do may have been added already. Check the deal's to-dos first.")).toBeTruthy();
  });

  // Cross-exam round 37: nothing failed when the same-tick latch was removed.
  it("two presses in the same tick send one add", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={vi.fn()} />);
    const add = screen.getByRole("button", { name: "Add as to-do" });
    act(() => {
      add.click();
      add.click();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
