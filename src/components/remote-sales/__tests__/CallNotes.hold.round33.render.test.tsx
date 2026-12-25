// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { CallNotes } from "../CallNotes";

/**
 * Supervisor round 33, broken 3 and 4: after "may have gone through", Add note stayed live and a second press posted
 * the note again; and a second note typed while the first saved was wiped when it answered.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, notes: [] as Array<{ id: number; atMs: null; body: string; authorName: string; createdAt: string }> };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      st.posts += 1;
      const body = (JSON.parse(String(init.body)) as { body: string }).body;
      await new Promise<void>((r) => { st.release = r; });
      if (post !== "drop") st.notes.push({ id: st.posts, atMs: null, body, authorName: "Ana", createdAt: "2026-12-25T00:00:00Z" });
      if (post === "ok") return new Response(JSON.stringify({ ok: true }));
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify({ canWrite: true, notes: st.notes }));
  }));
  render(<CallNotes sessionId="s1" />);
  return st;
}
const box = () => screen.getByLabelText("New note") as HTMLTextAreaElement;
const add = () => screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement;

describe("Call notes: holds and what was typed", () => {
  // Sweep 2026-12-25: a read that worked and does not show the note offers the same words again, on an explicit press.
  it("no answer and the list read again does not show it: Add note again anyway saves the same words", async () => {
    const st = mount("drop");
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(add());
    await act(async () => { st.release(); });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to save it.",
    );
    expect(add().textContent).toMatch(/Add note again anyway/);
    expect(add().disabled).toBe(false);
    expect(box().value).toBe("Send quote");
    fireEvent.click(add());
    expect(st.posts).toBe(2);
    await act(async () => { st.release(); });
    fireEvent.change(box(), { target: { value: "Send quote today" } });
    expect(add().textContent).not.toMatch(/again anyway/);
  });

  it("no answer but the list shows the note: the box clears and nothing is held", async () => {
    const st = mount("drop-landed");
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(add());
    await act(async () => { st.release(); });
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but the note was saved. It is in the notes above.");
  });

  it("a second note typed while the first saved is kept when it answers", async () => {
    const st = mount("ok");
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(add());
    fireEvent.change(box(), { target: { value: "Call back Friday" } });
    await act(async () => { st.release(); });
    expect(await screen.findByText("Send quote")).toBeTruthy();
    expect(box().value).toBe("Call back Friday");
  });
});
