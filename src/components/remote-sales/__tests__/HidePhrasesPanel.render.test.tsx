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

  it("adding a phrase with no answer says it may have been saved, reads the list again, and keeps the phrase", async () => {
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
    expect(await screen.findByText("The server did not answer, so this may have been saved. The list below is read again: check it before trying again, so it is not done twice.")).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/doctor appointment/, { selector: "span" })).toBeTruthy();
    expect((screen.getByLabelText("Phrase") as HTMLInputElement).value).toBe("doctor appointment");
  });
});
