// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SubjectNotes } from "../SubjectNotes";

/** Notes on a deal or contact (0464): list, add, remove your own; a failed read is said as one. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ID = "11111111-1111-4111-8111-111111111111";

describe("SubjectNotes", () => {
  it("a note with no answer says it probably did not go through when the read shows nothing, and keeps the text (review 2026-12-20)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ notes: [] }));
    }));
    render(<SubjectNotes subject="deal" id={ID} />);
    const box = (await screen.findByLabelText("Note on this deal")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Call back Monday" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByText(/probably did not go through/)).toBeTruthy();
    expect(box.value).toBe("Call back Monday");
  });
  it("lists notes, adds one and clears the box, and offers Remove only on your own", async () => {
    let notes = [{ id: 1, body: "Budget in Q1", byName: "Sam", at: "2026-12-11T10:00:00Z", mine: false }];
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body)) as { action: string; body?: string; noteId?: number };
        posts.push(b);
        if (b.action === "write") notes = [{ id: 2, body: b.body!, byName: "Me", at: "2026-12-12T10:00:00Z", mine: true }, ...notes];
        else notes = notes.filter((n) => n.id !== b.noteId);
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ notes }));
    }));
    render(<SubjectNotes subject="deal" id={ID} />);
    expect(await screen.findByText("Budget in Q1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.getByText(/Everyone who can see this deal reads its notes/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Note on this deal"), { target: { value: "Champion is Dana" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByText("Champion is Dana")).toBeTruthy();
    expect(posts[0]).toEqual({ action: "write", subject: "deal", id: ID, body: "Champion is Dana" });
    await waitFor(() => expect((screen.getByLabelText("Note on this deal") as HTMLTextAreaElement).value).toBe(""));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Champion is Dana")).toBeNull());
    expect(posts[1]).toEqual({ action: "remove", noteId: 2 });
  });
  it("a refused write keeps the text and says why; a failed read is said, not 'no notes'", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? new Response(JSON.stringify({ error: "That deal or contact isn't one you can add notes to." }), { status: 403 }) : new Response(JSON.stringify({ notes: [] }))));
    render(<SubjectNotes subject="contact" id={ID} />);
    expect(await screen.findByText("No notes yet.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Note on this contact"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((screen.getByLabelText("Note on this contact") as HTMLTextAreaElement).value).toBe("x");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<SubjectNotes subject="deal" id={ID} />);
    expect(await screen.findByText(/Couldn.t load the notes/)).toBeTruthy();
  });
  it("a reload that fails after adding a note keeps the notes and says they may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      reads += 1;
      if (reads === 2) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ notes: [{ id: 1, body: "Budget in Q1", byName: "Sam", at: "2026-12-11T10:00:00Z", mine: false }] }));
    }));
    render(<SubjectNotes subject="deal" id={ID} />);
    expect(await screen.findByText("Budget in Q1")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Note on this deal"), { target: { value: "Champion is Dana" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.getByText("Budget in Q1")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the notes/)).toBeNull();
  });
});
