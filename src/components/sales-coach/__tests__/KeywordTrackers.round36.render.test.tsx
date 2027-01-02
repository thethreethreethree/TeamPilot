// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Supervisor round 36 on saving a tracker: the whole form was cleared when the save answered, undoing what was changed
 * while it saved; after a lost answer the save buttons stayed live, so one more press saved it twice.
 */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const DRAFT = { id: "d1", name: "Disclosure", phrases: ["this call is recorded"], side: "rep", active: true, draft: true, kind: "keyword" };
const nameBox = () => screen.getByPlaceholderText("e.g. Competitors") as HTMLInputElement;
const words = () => screen.getByLabelText(/Words or phrases/) as HTMLTextAreaElement;
const draftBtn = () => screen.getByRole("button", { name: "Save as draft" }) as HTMLButtonElement;
async function fill() {
  await screen.findByText("Draft");
  fireEvent.change(nameBox(), { target: { value: "Price" } });
  fireEvent.change(words(), { target: { value: "price" } });
}

describe("KeywordTrackers: saving one (round 36)", () => {
  it("words changed while it saved stay; the name, unchanged, clears", async () => {
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) { await new Promise<void>((r) => { release = r; }); return new Response(JSON.stringify({ id: "n1" })); }
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
    }));
    render(<KeywordTrackers />);
    await fill();
    fireEvent.click(draftBtn());
    fireEvent.change(words(), { target: { value: "price\ncost" } });
    await act(async () => { release(); });
    expect(await screen.findByText(/Saved as a draft/)).toBeTruthy();
    expect(words().value).toBe("price\ncost");
    expect(nameBox().value).toBe("");
  });

  // Sweep 2026-12-25: a read that worked and does not show it offers the same save again, on purpose.
  it("no answer and not in the list read again: the save buttons turn into … again anyway, which send it once more", async () => {
    let writes = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) { writes += 1; throw new TypeError("Failed to fetch"); }
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
    }));
    render(<KeywordTrackers />);
    await fill();
    fireEvent.click(draftBtn());
    expect((await screen.findByText("The server did not answer, and this tracker is not in the list read just now, so it was probably not saved: pressing Add tracker again anyway sends it once more.")).getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: "Save as draft" })).toBeNull();
    const again = screen.getByRole("button", { name: "Save as draft again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Add tracker again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(writes).toBe(2));
    fireEvent.change(words(), { target: { value: "pricing" } });
    expect(draftBtn().disabled).toBe(false);
  });

  it("no answer and the list read again shows it: the form clears and says it was saved", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) throw new TypeError("Failed to fetch");
      reads += 1;
      const PRICE = { id: "p1", name: "Price", phrases: ["price"], side: "any", active: true, draft: true, kind: "keyword" };
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: reads === 1 ? [DRAFT] : [DRAFT, PRICE] }));
    }));
    render(<KeywordTrackers />);
    await fill();
    fireEvent.click(draftBtn());
    expect(await screen.findByText('The server did not answer, but "Price" was saved. It is in the list above.')).toBeTruthy();
    await waitFor(() => expect(nameBox().value).toBe(""));
    expect(draftBtn().disabled).toBe(false);
  });
});
