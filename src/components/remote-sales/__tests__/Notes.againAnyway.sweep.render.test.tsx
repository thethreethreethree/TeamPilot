// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CallNotes } from "../CallNotes";
import { SubjectNotes } from "../SubjectNotes";

/**
 * Sweep 2026-12-25: a note whose save got no answer used to be held until the words changed. Now a read that failed
 * keeps Add note off behind a Try again that only reads; a read that worked settles it: shown (box clears, said) or not
 * shown (Add note again anyway, with the same words).
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FAILED_CALL =
  "The server did not answer, so this note may have gone through, and the notes could not be read again. Add note waits until Try again reads them, so it is not saved twice.";
const FAILED_DEAL =
  "The server did not answer, so this note may have gone through, and the notes could not be read again. Add note waits until Try again reads them, so it is not added twice.";

describe("call notes: a failed read holds, Try again only reads", () => {
  it("holds Add note, says a second failure, then clears the box when a read shows the note", async () => {
    const st = { reads: 0, posts: 0, readOk: [true, false, false, true], notes: [] as Array<{ id: number; atMs: null; body: string; authorName: string; createdAt: string }> };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        st.posts += 1;
        st.notes.push({ id: 7, atMs: null, body: "Send quote", authorName: "Ana", createdAt: new Date().toISOString() });
        throw new TypeError("Failed to fetch");
      }
      const ok = st.readOk[st.reads] ?? true;
      st.reads += 1;
      if (!ok) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ canWrite: true, notes: st.notes }));
    }));
    render(<CallNotes sessionId="s1" />);
    const box = (await screen.findByLabelText("New note")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText(FAILED_CALL)).toBeTruthy();
    const add = screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.textContent).not.toMatch(/again anyway/);
    // Only one Try again: the refresh notice gives way to the held line's.
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(FAILED_CALL + " It still did not load.")).toBeTruthy();
    expect(st.posts).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(box.value).toBe(""));
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the note was saved. It is in the notes above.");
    expect(st.posts).toBe(1);
  });

  it("an earlier note with the same words does not count as this press", async () => {
    let posts = 0;
    const notes = [{ id: 1, atMs: null, body: "Send quote", authorName: "Ana", createdAt: "2026-12-20T00:00:00Z" }];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      return new Response(JSON.stringify({ canWrite: true, notes }));
    }));
    render(<CallNotes sessionId="s1" />);
    const box = (await screen.findByLabelText("New note")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText(/probably did not go through/)).toBeTruthy();
    expect(box.value).toBe("Send quote");
    fireEvent.click(screen.getByRole("button", { name: /Add note again anyway/ }));
    await waitFor(() => expect(posts).toBe(2));
  });
});

describe("deal notes: a failed read holds, the list from before may never have loaded", () => {
  it("holds Add note, says a second failure, and offers again anyway once a read shows nothing", async () => {
    const st = { reads: 0, posts: 0, readOk: [true, false, false, true] };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
      const ok = st.readOk[st.reads] ?? true;
      st.reads += 1;
      if (!ok) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ notes: [] }));
    }));
    render(<SubjectNotes subject="deal" id="d1" />);
    await screen.findByText("No notes yet.");
    const box = screen.getByLabelText("Note on this deal") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Budget approved" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText(FAILED_DEAL)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(FAILED_DEAL + " It still did not load.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/probably did not go through\. Press Add note again anyway to add it\./)).toBeTruthy();
    expect(st.posts).toBe(1);
    expect(box.value).toBe("Budget approved");
    fireEvent.click(screen.getByRole("button", { name: "Add note again anyway" }));
    await waitFor(() => expect(st.posts).toBe(2));
  });

  function neverLoaded(at: string) {
    const st = { reads: 0, posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
      st.reads += 1;
      if (st.reads === 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ notes: [{ id: 3, body: "Budget approved", byName: "Ana", at, mine: true }] }));
    }));
    render(<SubjectNotes subject="deal" id="d1" />);
    return st;
  }
  async function pressWithListUnread() {
    await screen.findByText("Couldn't load the notes.");
    fireEvent.change(screen.getByLabelText("Note on this deal"), { target: { value: "Budget approved" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
  }

  it("list never loaded: an earlier note with these words is not this press", async () => {
    neverLoaded("2026-01-01T00:00:00Z");
    await pressWithListUnread();
    expect(await screen.findByText(/probably did not go through/)).toBeTruthy();
    expect((screen.getByLabelText("Note on this deal") as HTMLTextAreaElement).value).toBe("Budget approved");
  });

  it("list never loaded: a note made since the press is this press", async () => {
    neverLoaded(new Date(Date.now() + 1000).toISOString());
    await pressWithListUnread();
    await waitFor(() => expect((screen.getByLabelText("Note on this deal") as HTMLTextAreaElement).value).toBe(""));
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the note was added. It is in the notes below.");
  });

  it("list never loaded: a note whose time cannot be read may be either, and says so", async () => {
    neverLoaded("not a time");
    await pressWithListUnread();
    expect(await screen.findByText(/it may be an earlier one/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add note again anyway" })).toBeTruthy();
  });
});
