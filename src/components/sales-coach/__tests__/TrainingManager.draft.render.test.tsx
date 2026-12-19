// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/** F17.3: opened from a call (?fromSession=…), the manager can have the AI draft the scenario, then edit and save it. */
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
const drafts: unknown[] = [];
beforeEach(() => {
  drafts.length = 0;
  window.history.replaceState(null, "", "/dashboard/remote-sales/training?fromSession=call-1");
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url === "/api/coach/remote/scenarios/draft") {
      drafts.push(JSON.parse(init!.body!));
      return json({ draft: { title: "The price-shopper", persona: "Busy owner with two quotes", situation: "Wants the lowest price.", focus: "Price objection" } });
    }
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ scenarios: [], tags: [], stages: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
    return json({}, false);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("TrainingManager — draft from a call", () => {
  it("fills the form from the call's draft for the manager to check", async () => {
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft it from the call" }));
    expect(await screen.findByDisplayValue("The price-shopper")).toBeTruthy();
    expect(screen.getByDisplayValue("Busy owner with two quotes")).toBeTruthy();
    expect(screen.getByDisplayValue("Price objection")).toBeTruthy();
    expect(screen.getByText(/check it, change anything, then save/)).toBeTruthy();
    expect(drafts).toEqual([{ sessionId: "call-1" }]);
  });
});

describe("TrainingManager — a simple scenario form (Coaching mode edits 2026-12-20)", () => {
  it("Channel, length and pass mark are kept, closed; a scenario saves with their defaults; opened, they save what's set", async () => {
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (url === "/api/coach/remote/scenarios" && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ scenario: { id: "x" } });
      }
      if (url.startsWith("/api/coach/remote/scenarios")) return json({ scenarios: [], tags: [], stages: [], items: [] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
      return json({}, false);
    }));
    render(<TrainingManager />);
    const fold = await screen.findByRole("button", { name: "Channel, length and pass mark" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/Length \(minutes\)/)).toBeNull();
    expect(screen.queryByText(/Pass mark/)).toBeNull();
    expect(screen.getByText("Difficulty")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("The price-shopper on the phone"), { target: { value: "T" } });
    fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ title: "T", passScore: null });
    expect(typeof posts[0]!.lengthMin).toBe("number");
    // the save clears the form; wait for that before filling it again
    await vi.waitFor(() => expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe(""));
    fireEvent.click(fold);
    fireEvent.change(screen.getByLabelText(/Pass mark/), { target: { value: "70" } });
    fireEvent.change(screen.getByPlaceholderText("The price-shopper on the phone"), { target: { value: "T2" } });
    fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
    await vi.waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({ passScore: 70 });
  });
});
