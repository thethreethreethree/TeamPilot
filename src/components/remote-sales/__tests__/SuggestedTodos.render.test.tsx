// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SuggestedTodos } from "../SuggestedTodos";
import type { Suggestion } from "@/lib/coach/remote/revenue/suggestedTodos";

/** C-ENG-09: a suggestion says why and when it expires; Add makes a deal to-do due today; Not now hides it until it expires. */
const S = (o: Partial<Suggestion> = {}): Suggestion => ({ key: "book_meeting:p1:2026-12-10", kind: "book_meeting", prospectId: "p1", dealName: "Acme", title: "Book the next meeting with Acme", why: "No meeting booked since the Dec 10 call.", callDay: "2026-12-10", expires: "2026-12-17", ...o });
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SuggestedTodos", () => {
  it("Add as to-do posts the deal's todo action, due today, then reloads Today", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", f);
    const onAdded = vi.fn();
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={onAdded} />);
    expect(screen.getByText(/No meeting booked since the Dec 10 call/)).toBeTruthy();
    expect(screen.getByText(/expires/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(f.mock.calls[0]![0]).toBe("/api/coach/remote/prospects/p1");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ action: "todo", title: "Book the next meeting with Acme", due: "2026-12-12" });
  });
  it("a refused add is said, and the suggestion stays", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Deal not found." }), { status: 404 })));
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Book the next meeting with Acme")).toBeTruthy();
  });
  it("Not now hides it in this browser until it expires", () => {
    const { unmount } = render(<SuggestedTodos suggestions={[S(), S({ key: "follow_up:p1:2026-12-10", kind: "follow_up", title: "Follow up on the Dec 10 call with Acme", expires: "2026-12-13" })]} today="2026-12-12" onAdded={() => {}} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Not now" })[0]!);
    expect(screen.queryByText("Book the next meeting with Acme")).toBeNull();
    expect(screen.getByText("Follow up on the Dec 10 call with Acme")).toBeTruthy();
    unmount();
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-12" onAdded={() => {}} />);
    expect(screen.queryByText("Book the next meeting with Acme")).toBeNull();
    cleanup();
    // After it expires the hide is dropped (and so would the suggestion be, server-side).
    render(<SuggestedTodos suggestions={[S()]} today="2026-12-18" onAdded={() => {}} />);
    expect(screen.getByText("Book the next meeting with Acme")).toBeTruthy();
  });
});
