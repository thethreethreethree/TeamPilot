// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/** Collections ladder (review 2026-12-17): a double click on Remove sends one delete, not two. */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const error = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error, info: vi.fn(), warn: vi.fn() }) }));

import CollectionsPage from "../collections/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Collections — remove a ladder step", () => {
  it("a double click sends one delete and shows no false failure", async () => {
    let release: () => void = () => {};
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        calls.push(String(u));
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ worklist: [], policies: [{ id: "p1", stage: 1, days_overdue: 7, action: "email", label: "Reminder" }] }), { status: 200 });
    }));
    render(<CollectionsPage />);
    const btn = await screen.findByRole("button", { name: "Remove" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(calls.length).toBe(1));
    release();
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    expect(calls.length).toBe(1);
    expect(error).not.toHaveBeenCalled();
  });
});

describe("Collections: a ladder that never loaded stays said when its Try again fails (supervisor 2026-12-24)", () => {
  it("the line and its Try again stay under the page banner", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      reads += 1;
      if (reads === 1) return new Response(JSON.stringify({ worklist: [], policies: [], policiesFailed: true }), { status: 200 });
      throw new TypeError("Failed to fetch");
    }));
    render(<CollectionsPage />);
    await screen.findByText(/Couldn.t load your escalation ladder/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toBe(2));
    await screen.findByText(/may be out of date/);
    expect(screen.getByText(/Couldn.t load your escalation ladder/)).toBeTruthy();
    // The ladder line keeps its own Try again, and the page banner now has one too.
    const ladder = screen.getByText(/Couldn.t load your escalation ladder/).closest('[role="alert"]') as HTMLElement;
    expect(within(ladder).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(2);
    expect(screen.queryByText(/Nothing is being chased/)).toBeNull();
  });
});
