// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CallNotes } from "../CallNotes";

/**
 * Cross-exam round 72 (claim 2: "the screens act on [the refusal] without losing typed text"). The 410 path keeps the words, but
 * the no-answer path does not: the POST gets a gateway timeout (the insert can sit waiting on the erasure's FOR UPDATE
 * lock), CallNotes re-reads the notes, and the GET now answers { canWrite: false, erased: true, notes: [] }. load()
 * ignores `erased`, canWrite flips off, erasedLine is never set, and the whole panel returns null: the typed note
 * vanishes with no reason given.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a note whose save got no answer on a call erased meanwhile", () => {
  it("still shows why and keeps the typed words", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response("<html>504 Gateway Timeout</html>", { status: 504 });
      gets += 1;
      return new Response(JSON.stringify(gets === 1 ? { canWrite: true, notes: [] } : { canWrite: false, erased: true, notes: [] }));
    }));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Jane wants the quote Friday" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    await waitFor(() => expect(gets).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/was erased at a customer's request/)).not.toBeNull();
    expect(screen.queryByText(/Jane wants the quote Friday/)).not.toBeNull();
  });
});
