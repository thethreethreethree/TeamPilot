// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/**
 * A scenario saved, then the reload after it fails: the manager keeps what it showed and says the list may be out of
 * date, instead of turning into "Couldn't load training" a moment after "saved" (review 2026-12-24).
 */
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
const scenario = { id: "s1", title: "The price-shopper", persona: "p", situation: "s", focus: "f", channel: "phone", difficulty: "intermediate", length_min: 5, pass_score: null, retired_at: null, created_at: "2026-12-01T00:00:00Z" };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TrainingManager — a reload that fails", () => {
  it("after a save keeps the scenarios on screen and says they may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/scenarios" && init?.method === "POST") return json({ scenario: { id: "x" } });
      if (url === "/api/coach/remote/scenarios") {
        reads += 1;
        if (reads > 1) return Promise.reject(new TypeError("Failed to fetch"));
        return json({ scenarios: [scenario] });
      }
      if (url.startsWith("/api/coach/remote/scenarios")) return json({ tags: [], stages: [], items: [] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
      return json({}, false);
    }));
    render(<TrainingManager />);
    expect((await screen.findAllByText("The price-shopper")).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByPlaceholderText("The price-shopper on the phone"), { target: { value: "New one" } });
    fireEvent.click(screen.getByRole("button", { name: /Save scenario/ }));
    expect(await screen.findByText(/Couldn.t refresh training\. What is shown is from the last load and may be out of date/)).toBeTruthy();
    expect(screen.getAllByText("The price-shopper").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Couldn.t load training/)).toBeNull();
  });

  it("a first load that fails still says so with Try again", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    render(<TrainingManager />);
    expect(await screen.findByText(/Couldn.t load training\./)).toBeTruthy();
  });
});
