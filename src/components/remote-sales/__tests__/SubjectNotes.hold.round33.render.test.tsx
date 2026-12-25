// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { SubjectNotes } from "../SubjectNotes";

/**
 * Supervisor round 33, broken 3 and 4: a deal note with no answer left Add note live (a second press added it twice),
 * and a note typed while the first saved was wiped when it answered.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, notes: [] as Array<{ id: number; body: string; byName: string; at: string; mine: boolean }> };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const body = (JSON.parse(String(init.body)) as { body: string }).body;
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.notes.push({ id: st.posts, body, byName: "Ana", at: "2026-12-25T00:00:00Z", mine: true });
      if (post === "ok") return new Response(JSON.stringify({ ok: true }));
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify({ notes: st.notes }));
  }));
  render(<SubjectNotes subject="deal" id="d1" />);
  return st;
}
const box = () => screen.getByLabelText("Note on this deal") as HTMLTextAreaElement;
const add = () => screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement;

describe("Deal notes: holds and what was typed", () => {
  // Sweep 2026-12-25: a read that worked and does not show the note offers the same words again, on an explicit press.
  it("no answer and the list read again does not show it: Add note again anyway adds the same words", async () => {
    const st = mount("drop");
    await screen.findByText("No notes yet.");
    fireEvent.change(box(), { target: { value: "Budget approved" } });
    fireEvent.click(add());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to add it.",
    );
    expect(add().textContent).toBe("Add note again anyway");
    expect(box().value).toBe("Budget approved");
    fireEvent.submit(add().closest("form")!);
    expect(st.posts).toBe(2);
    await act(async () => { st.release(); });
  });

  it("no answer but the list shows my note: the box clears with no alert", async () => {
    const st = mount("drop-landed");
    await screen.findByText("No notes yet.");
    fireEvent.change(box(), { target: { value: "Budget approved" } });
    fireEvent.click(add());
    await act(async () => { st.release(); });
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the note was added. It is in the notes below.");
  });

  it("a note typed while the first saved is kept when it answers", async () => {
    const st = mount("ok");
    await screen.findByText("No notes yet.");
    fireEvent.change(box(), { target: { value: "Budget approved" } });
    fireEvent.click(add());
    fireEvent.change(box(), { target: { value: "Legal next week" } });
    await act(async () => { st.release(); });
    expect(await screen.findByText("Budget approved")).toBeTruthy();
    expect(box().value).toBe("Legal next week");
  });

  // Supervisor round 35, broken 3: Remove cleared the only line saying why Add note was off.
  it("a held note keeps its reason on screen after another note is removed", async () => {
    const st = { posts: 0, notes: [{ id: 9, body: "Old note", byName: "Ana", at: "2026-12-24T00:00:00Z", mine: true }] };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        st.posts += 1;
        const p = JSON.parse(String(init.body)) as { action: string };
        if (p.action === "write") throw new TypeError("Failed to fetch");
        st.notes = [];
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ notes: st.notes }));
    }));
    render(<SubjectNotes subject="deal" id="d1" />);
    await screen.findByText("Old note");
    fireEvent.change(box(), { target: { value: "Budget approved" } });
    fireEvent.click(add());
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(screen.queryByText("Old note")).toBeNull());
    expect(add().textContent).toBe("Add note again anyway");
    expect(screen.getByRole("alert").textContent).toMatch(/probably did not go through\. Press Add note again anyway/);
  });
});
