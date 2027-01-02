// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Supervisor round 38: after a tracker save with no answer, the held line stayed once the name or words changed, and a
 * failed re-read said "Reload the page in a moment", which threw away the form. The line now goes when the words change,
 * and a failed re-read offers Try again, which reads the list and keeps what was typed.
 */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

const DRAFT = { id: "d1", name: "Disclosure", phrases: ["this call is recorded"], side: "rep", active: true, draft: true, kind: "keyword", within_first_seconds: 120 };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(readFails: (n: number) => boolean = () => false) {
  const seen = { reads: 0, writes: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
    if (init?.method) { seen.writes += 1; throw new TypeError("Failed to fetch"); }
    seen.reads += 1;
    if (readFails(seen.reads)) return new Response("{}", { status: 503 });
    return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
  }));
  render(<KeywordTrackers />);
  return seen;
}
const nameBox = () => screen.getByPlaceholderText("e.g. Competitors") as HTMLInputElement;
const words = () => screen.getByLabelText(/Words or phrases/) as HTMLTextAreaElement;
async function fillAndAdd() {
  await screen.findByText("Draft");
  fireEvent.change(nameBox(), { target: { value: "Price" } });
  fireEvent.change(words(), { target: { value: "price" } });
  fireEvent.click(screen.getByRole("button", { name: "Add tracker" }));
}

describe("KeywordTrackers (round 38)", () => {
  it("the held line goes once the name changes", async () => {
    setup();
    await fillAndAdd();
    await screen.findByText("The server did not answer, and this tracker is not in the list read just now, so it was probably not saved: pressing Add tracker again anyway sends it once more.");
    fireEvent.change(nameBox(), { target: { value: "Pricing" } });
    expect(screen.queryByText(/may have been saved/)).toBeNull();
    expect((screen.getByRole("button", { name: "Add tracker" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a failed re-read offers Try again, which reads the list and keeps the form", async () => {
    const seen = setup((n) => n === 2);
    await fillAndAdd();
    expect(await screen.findByText("The server did not answer, so the tracker may have been saved, and the list could not be read again. Saving it again would save it twice if the first one went.")).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    expect((screen.getByRole("button", { name: "Add tracker" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, and this tracker is not in the list read just now, so it was probably not saved: pressing Add tracker again anyway sends it once more.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add tracker again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    await waitFor(() => expect(seen.reads).toBe(3));
    expect(nameBox().value).toBe("Price");
    expect(words().value).toBe("price");
    expect(seen.writes).toBe(1);
  });

  it("a failed re-read after Go live offers Try again too", async () => {
    setup((n) => n === 2);
    await screen.findByText("Draft");
    fireEvent.click(screen.getByRole("button", { name: /Go live|Put it live/ }));
    expect(await screen.findByText("The server did not answer, so it may be live now, and the list could not be read again. Try again to read it before pressing again.")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, so it may be live now. The list has been read again: check it before pressing again.")).toBeTruthy();
  });
});
