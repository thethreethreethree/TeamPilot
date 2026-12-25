// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { CallNotes } from "../CallNotes";
import { SubjectNotes } from "../SubjectNotes";

/**
 * Cross-exam round 36, D5: a held note stored "could not be read again" once and kept saying it after a Try again read
 * worked. M12: the held reason stays on screen in CallNotes when another message has taken the line's place.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("call notes (round 36)", () => {
  it("after Try again reads the notes, the held line no longer says they could not be read", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ canWrite: true, notes: [] }));
    }));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText(/the notes could not be read again/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to save it.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it("a held note keeps its reason on screen after another save's refusal took the line", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        posts += 1;
        if (posts === 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ error: "Notes are 2000 characters at most." }), { status: 400 });
      }
      return new Response(JSON.stringify({ canWrite: true, notes: [] }));
    }));
    render(<CallNotes sessionId="s1" />);
    const box = (await screen.findByLabelText("New note")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    await screen.findByText(/probably did not go through/);
    fireEvent.change(box, { target: { value: "Send quote today" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText("Notes are 2000 characters at most.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "Send quote" } });
    expect(screen.getByRole("button", { name: /Add note/ }).textContent).toMatch(/Add note again anyway/);
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain(
      "The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to save it.",
    );
  });
});

describe("deal notes (round 36)", () => {
  it("after Try again reads the notes, the held line no longer says they could not be read", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ notes: [] }));
    }));
    render(<SubjectNotes subject="deal" id="d1" />);
    await screen.findByText("No notes yet.");
    fireEvent.change(screen.getByLabelText("Note on this deal"), { target: { value: "Budget approved" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText(/the notes could not be read again/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to add it.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
