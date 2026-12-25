// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { HidePhrasesPanel } from "../HidePhrasesPanel";

/** Hide phrases: a failed read offers Try again, and a reload after adding a phrase that fails keeps the list (2026-12-24 sweep). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const P1 = { id: "p1", phrase: "personal call", hiding: 2 };

describe("HidePhrasesPanel", () => {
  it("a failed first read offers Try again, which shows the phrases when it reads", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] })))));
    render(<HidePhrasesPanel />);
    await screen.findByText(/Couldn.t load hide phrases/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/personal call/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load hide phrases/)).toBeNull();
  });

  it("a reload after adding a phrase that fails keeps the list and says it may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ checking: 3 }));
      return ++reads === 1 ? new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] })) : new Response("{}", { status: 500 });
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(screen.getByLabelText("Phrase"), { target: { value: "doctor appointment" } });
    fireEvent.click(screen.getByRole("button", { name: "Add phrase" }));
    expect(await screen.findByText(/Couldn.t refresh the hide phrases\. What is shown is from the last load/)).toBeTruthy();
    expect(screen.getByText(/personal call/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
  });

  // Sweep 2026-12-25: a list read again that shows the phrase settles it; the box clears, since it still holds the phrase.
  it("adding a phrase with no answer reads the list again, and a list that shows it settles the add", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads++;
      return new Response(JSON.stringify({ phrases: reads === 1 ? [P1] : [P1, { id: "p2", phrase: "doctor appointment", hiding: 0 }], hiddenCalls: [] }));
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(screen.getByLabelText("Phrase"), { target: { value: "doctor appointment" } });
    fireEvent.click(screen.getByRole("button", { name: "Add phrase" }));
    expect(await screen.findByText('The server did not answer, but "doctor appointment" is on the list above.')).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/doctor appointment/, { selector: "span" })).toBeTruthy();
    expect((screen.getByLabelText("Phrase") as HTMLInputElement).value).toBe("");
  });

  it("adding a phrase with no answer and a re-read that fails says the list could not be read, and keeps the list", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      if (++reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] }));
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(screen.getByLabelText("Phrase"), { target: { value: "doctor appointment" } });
    fireEvent.click(screen.getByRole("button", { name: "Add phrase" }));
    expect(await screen.findByText('The server did not answer, so "doctor appointment" may have been saved, and the list could not be read again. Try again to read it before adding the phrase again.')).toBeTruthy();
    expect(screen.queryByText(/was read again/)).toBeNull();
    expect(screen.getByText(/personal call/)).toBeTruthy();
    expect((screen.getByLabelText("Phrase") as HTMLInputElement).value).toBe("doctor appointment");
  });

  it("a gateway page with no sentence is taken as no answer, not as a refusal", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response("<html>Bad gateway</html>", { status: 502 });
      reads++;
      return new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] }));
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(screen.getByLabelText("Phrase"), { target: { value: "doctor appointment" } });
    fireEvent.click(screen.getByRole("button", { name: "Add phrase" }));
    expect(await screen.findByText(/may have been saved\. The list above was read again and does not show it\. Add it again anyway: if it was saved, it is not added twice\./)).toBeTruthy();
    expect(screen.queryByText("That didn't work.")).toBeNull();
    expect(reads).toBe(2);
  });

  it("added with recent calls unchecked: does not advise adding it again", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ checking: null }));
      return new Response(JSON.stringify({ phrases: [P1], hiddenCalls: [] }));
    }));
    render(<HidePhrasesPanel />);
    await screen.findByText(/personal call/);
    fireEvent.change(screen.getByLabelText("Phrase"), { target: { value: "doctor appointment" } });
    fireEvent.click(screen.getByRole("button", { name: "Add phrase" }));
    expect(await screen.findByText("Added. New calls are checked as they come in, but recent calls couldn't be checked.")).toBeTruthy();
    expect(screen.queryByText(/again later/)).toBeNull();
  });
});
