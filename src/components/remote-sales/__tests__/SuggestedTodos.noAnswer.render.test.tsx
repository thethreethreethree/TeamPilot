// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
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
});
