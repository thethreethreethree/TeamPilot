// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Sweep 2026-12-25 (cross-exam round 40): after a Try again that works turns the held line into its read form, that line
 * is still the held line: no amber line repeats it, and it goes once the name changes.
 */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

const DRAFT = { id: "d1", name: "Disclosure", phrases: ["this call is recorded"], side: "rep", active: true, draft: true, kind: "keyword", within_first_seconds: 120 };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("KeywordTrackers (round 40)", () => {
  it("a Try again that works keeps the held line single, and it goes once the name changes", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) return new Response("{}", { status: 503 });
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
    }));
    render(<KeywordTrackers />);
    await screen.findByText("Draft");
    const nameBox = screen.getByPlaceholderText("e.g. Competitors") as HTMLInputElement;
    fireEvent.change(nameBox, { target: { value: "Price" } });
    fireEvent.change(screen.getByLabelText(/Words or phrases/), { target: { value: "price" } });
    fireEvent.click(screen.getByRole("button", { name: "Add tracker" }));
    await screen.findByText("The server did not answer, so the tracker may have been saved, and the list could not be read again. Saving it again would save it twice if the first one went.");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, and this tracker is not in the list read just now, so it was probably not saved: pressing Add tracker again anyway sends it once more.")).toBeTruthy();
    expect(screen.getAllByText(/may have been saved|probably not saved/)).toHaveLength(1);
    fireEvent.change(nameBox, { target: { value: "Pricing" } });
    expect(screen.queryByText(/may have been saved|probably not saved/)).toBeNull();
    expect((screen.getByRole("button", { name: "Add tracker" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
