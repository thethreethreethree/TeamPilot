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
  it("no answer and not in the list: Add note holds until the words change", async () => {
    const st = mount("drop");
    await screen.findByText("No notes yet.");
    fireEvent.change(box(), { target: { value: "Budget approved" } });
    fireEvent.click(add());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have gone through\. Check the notes below, then change the words/);
    expect(add().disabled).toBe(true);
    fireEvent.submit(add().closest("form")!);
    expect(st.posts).toBe(1);
    fireEvent.change(box(), { target: { value: "Budget approved by CFO" } });
    expect(add().disabled).toBe(false);
  });

  it("no answer but the list shows my note: the box clears with no alert", async () => {
    const st = mount("drop-landed");
    await screen.findByText("No notes yet.");
    fireEvent.change(box(), { target: { value: "Budget approved" } });
    fireEvent.click(add());
    await act(async () => { st.release(); });
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();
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
    expect(add().disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/may have gone through already\. Check the notes below, then change the words/);
  });
});
