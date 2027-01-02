// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { CallNotes } from "../CallNotes";

/**
 * Supervisor round 71: a note added to a call that was erased meanwhile was told "Couldn't save the note" and invited
 * to try again forever. It now says the call was erased, Add note goes, and the typed words stay on screen.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("adding a note to a call erased meanwhile", () => {
  it("says why, stops offering Add note, and keeps the words", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(String(init.body));
        return new Response(JSON.stringify({ error: "This call was erased at a customer's request, so nothing can be added to it.", erased: true }), { status: 410 });
      }
      return new Response(JSON.stringify({ canWrite: true, notes: [] }));
    }));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send the quote Friday" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect((await screen.findByRole("status")).textContent).toBe("This call was erased at a customer's request, so nothing can be added to it.");
    expect(screen.queryByRole("button", { name: /Add note/ })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Note not saved").textContent).toBe("Not saved: Send the quote Friday");
    expect(posts).toHaveLength(1);
  });
  it("a note that saves is not marked erased", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? new Response(JSON.stringify({ ok: true })) : new Response(JSON.stringify({ canWrite: true, notes: [] }))));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "ok" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByRole("button", { name: /Add note/ })).toBeTruthy();
    expect(screen.queryByText(/was erased/)).toBeNull();
  });
});
