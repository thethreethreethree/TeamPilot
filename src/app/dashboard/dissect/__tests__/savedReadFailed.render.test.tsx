// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Dissect's saved list (review 2026-12-14): a failed read says so — never "Nothing saved yet" over saved work — and a
 * saved dissection that fails to open says so instead of the click doing nothing.
 */
vi.mock("@/components/learning/LearningHint", () => ({
  LearningHint: ({ children }: { children: React.ReactNode }) => children,
}));
// jsdom has no scrollIntoView; the page scrolls the thread end on every change.
Element.prototype.scrollIntoView = vi.fn();

import DissectPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Dissect — saved dissections", () => {
  it("a failed list read says it couldn't load, not that nothing is saved", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    render(<DissectPage />);
    expect(await screen.findByText(/Couldn.t load your saved dissections/)).toBeTruthy();
    expect(screen.queryByText(/Nothing saved yet/)).toBeNull();
  });
  it("an empty list still says nothing is saved yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ topics: [] }) })));
    render(<DissectPage />);
    expect(await screen.findByText(/Nothing saved yet/)).toBeTruthy();
  });
  it("a saved dissection that fails to open says so", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/dissect/topics"
          ? { ok: true, status: 200, json: async () => ({ topics: [{ id: "d1", title: "The deploy problem", createdAt: "2026-12-01T00:00:00Z" }] }) }
          : { ok: false, status: 500, json: async () => ({}) },
      ),
    );
    render(<DissectPage />);
    fireEvent.click(await screen.findByRole("button", { name: "The deploy problem" }));
    await waitFor(() => expect(screen.getByText(/Couldn.t open that saved dissection/)).toBeTruthy());
  });
});
