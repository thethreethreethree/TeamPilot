// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A tracker write that gets no answer (2026-12-24): a dropped connection used to throw past the buttons and show
 * nothing. It now says the change may have happened, keeps the form, and reads the list again.
 */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

const DRAFT = { id: "d1", name: "Disclosure", phrases: ["this call is recorded"], side: "rep", active: true, draft: true, kind: "keyword", within_first_seconds: 120 };
type Write = "throw" | "gateway" | "timeout" | "sentence500" | "bare4xx";

function setup(write: Write) {
  const seen = { reads: 0, writes: 0 };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) {
        seen.writes += 1;
        if (write === "throw") throw new TypeError("Failed to fetch");
        if (write === "gateway") return new Response("<html>Gateway timeout</html>", { status: 504 });
        if (write === "timeout") return new Response("", { status: 408 });
        if (write === "sentence500") return new Response(JSON.stringify({ error: "Couldn't save the tracker right now." }), { status: 500 });
        return new Response("<html>Too many</html>", { status: 429 });
      }
      seen.reads += 1;
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
    })
  );
  render(<KeywordTrackers />);
  return seen;
}

async function fillForm() {
  await screen.findByText("Draft");
  fireEvent.change(screen.getByPlaceholderText("e.g. Competitors"), { target: { value: "Price" } });
  fireEvent.change(screen.getByLabelText(/Words or phrases/), { target: { value: "price" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("KeywordTrackers when a write gets no answer", () => {
  // "timeout": the copy of the rule this screen kept left out a 408 (now the shared answerMayHaveLanded).
  it.each(["throw", "gateway", "timeout"] as const)("%s on save: says it may be saved, keeps the form, reads the list again", async (write) => {
    const seen = setup(write);
    await fillForm();
    const before = seen.reads;
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText(/The server did not answer, and this tracker is not in the list read just now/)).toBeTruthy();
    await waitFor(() => expect(seen.reads).toBe(before + 1));
    expect((screen.getByPlaceholderText("e.g. Competitors") as HTMLInputElement).value).toBe("Price");
    expect((screen.getByLabelText(/Words or phrases/) as HTMLTextAreaElement).value).toBe("price");
    expect(seen.writes).toBe(1);
  });

  it.each([
    ["sentence500", /Couldn't save the tracker right now\./],
    ["bare4xx", /^Couldn't save the tracker\.$/],
  ] as const)("%s on save is said as a refusal, without reading the list again", async (write, sentence) => {
    const seen = setup(write);
    await fillForm();
    const before = seen.reads;
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(screen.queryByText(/may have been saved/)).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.reads).toBe(before);
  });

  it("no answer and a re-read that works: says the list was read again, and shows the tracker the read found", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) throw new TypeError("Failed to fetch");
      reads += 1;
      const PRICE = { id: "p1", name: "Price talk", phrases: ["price"], side: "any", active: true, draft: true, kind: "keyword" };
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: reads === 1 ? [DRAFT] : [DRAFT, PRICE] }));
    }));
    render(<KeywordTrackers />);
    await fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    // Supervisor round 36: the read found a tracker by another name, so this one is not counted as saved.
    expect(await screen.findByText("The server did not answer, and this tracker is not in the list read just now, so it was probably not saved: pressing Add tracker again anyway sends it once more.")).toBeTruthy();
    expect(screen.getByText("Price talk")).toBeTruthy();
  });

  it("no answer and a re-read that fails: says the list could not be read, and keeps the list on screen", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
    }));
    render(<KeywordTrackers />);
    await fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("The server did not answer, so the tracker may have been saved, and the list could not be read again. Saving it again would save it twice if the first one went.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save as draft" }) as HTMLButtonElement).disabled).toBe(true);
    expect(reads).toBe(2);
    expect(screen.getByText("Disclosure")).toBeTruthy();
    expect((screen.getByPlaceholderText("e.g. Competitors") as HTMLInputElement).value).toBe("Price");
  });

  it("Go live with no answer and a re-read that fails says the list could not be read, never that it was", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method) throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ available: true, canManage: true, trackers: [DRAFT] }));
    }));
    render(<KeywordTrackers />);
    fireEvent.click(await screen.findByRole("button", { name: "Go live" }));
    expect(await screen.findByText("The server did not answer, so it may be live now, and the list could not be read again. Try again to read it before pressing again.")).toBeTruthy();
    expect(screen.getByText("Disclosure")).toBeTruthy();
  });

  it("Go live with no answer says it may be live, and the button is usable again", async () => {
    setup("throw");
    fireEvent.click(await screen.findByRole("button", { name: "Go live" }));
    expect(await screen.findByText("The server did not answer, so it may be live now. The list has been read again: check it before pressing again.")).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Go live" }) as HTMLButtonElement).disabled).toBe(false));
  });
});
