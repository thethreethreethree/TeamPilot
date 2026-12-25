// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { CallNotes } from "../CallNotes";
import { ThemeSpotter } from "../ThemeSpotter";

/**
 * A remote-sales create whose answer was lost may have been made. These said "Couldn't save the note" or "Couldn't
 * start the analysis", so a second press posted the note twice or started (and billed) a second analysis. They now say
 * it may have gone through, read the list again, and keep what was typed (2026-12-24 sweep).
 */
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Call notes: a note whose answer was lost", () => {
  it("reads the notes again, says it probably did not go through, and keeps the draft", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      reads++;
      return json({ canWrite: true, notes: [] });
    }));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    // Sweep 2026-12-25: the re-read worked and shows nothing, so the same words are offered again.
    expect(await screen.findByText(/probably did not go through/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add note again anyway" })).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect((screen.getByLabelText("New note") as HTMLTextAreaElement).value).toBe("Send quote");
  });
  it("a refusal says why and reads nothing again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return json({ error: "Notes are limited to 2,000 characters." }, 400);
      reads++;
      return json({ canWrite: true, notes: [] });
    }));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    expect(await screen.findByText("Notes are limited to 2,000 characters.")).toBeTruthy();
    expect(reads).toBe(1);
  });
});

describe("Theme Spotter: an analysis whose answer was lost (a gateway page)", () => {
  it("says it may have started and reads the list again instead of inviting a second, billed run", async () => {
    let listReads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.resolve(new Response("<html>504 Gateway Timeout</html>", { status: 504 }));
      if (url.includes("/trackers")) return json({ trackers: [] });
      listReads++;
      return json({ available: true, remaining: 19, analyses: [] });
    }));
    render(<ThemeSpotter />);
    fireEvent.change(await screen.findByLabelText("Question"), { target: { value: "Why do they hesitate?" } });
    fireEvent.click(screen.getByRole("button", { name: "Find themes" }));
    // Supervisor round 39, broken 2: a list read that shows nothing offers "Find themes again anyway".
    expect(await screen.findByText(/this analysis is not in the list read just now, so it probably did not start/)).toBeTruthy();
    await waitFor(() => expect(listReads).toBe(2));
    expect(screen.queryByText("Couldn't start the analysis.")).toBeNull();
  });
});
