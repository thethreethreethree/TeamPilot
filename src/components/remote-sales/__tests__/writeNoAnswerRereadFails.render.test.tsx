// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 27. After a write with no answer, these panels read their list again so the person can see whether it
 * went through. A write usually gets no answer because the connection dropped, so that re-read often fails too. In
 * these panels a failed read replaces the whole panel (CallNotes: "Couldn't load the notes on this call."; ShareWithColleague:
 * the panel disappears), so the "may have gone through, check before trying again" sentence is never shown, and the
 * person, after pressing Try again, finds the draft still in the box and is invited to post it a second time. The
 * batch's own tests only cover a re-read that succeeds.
 *
 * Fixed in round 27: a failed re-read keeps the panel (only a failed first read replaces it), so these are plain it().
 * They also check the typed text survives, since the person needs it if the write did not go through.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "me" }));
import { CallNotes } from "../CallNotes";
import { ShareWithColleague } from "../ShareWithColleague";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));

describe("a write with no answer whose re-read also fails (the connection is still down)", () => {
  it("Call notes still says the note may have gone through", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      reads++;
      return reads === 1 ? json({ canWrite: true, notes: [] }) : Promise.reject(new TypeError("Failed to fetch"));
    }));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/may have gone through/, {}, { timeout: 500 })).toBeTruthy();
    expect((screen.getByLabelText("New note") as HTMLTextAreaElement).value).toBe("Send quote");
    // Sweep 2026-12-25: the held line carries its own Try again, and Add note waits for it, so the note is not saved twice.
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect((screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("control: Call notes, re-read that lands and does not show the note, offers the same words again", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? Promise.reject(new TypeError("Failed to fetch")) : json({ canWrite: true, notes: [] })));
    render(<CallNotes sessionId="s1" />);
    fireEvent.change(await screen.findByLabelText("New note"), { target: { value: "Send quote" } });
    fireEvent.click(screen.getByRole("button", { name: /Add note/ }));
    // Sweep 2026-12-25: a read that worked and shows nothing says it probably did not go through.
    expect(await screen.findByText(/probably did not go through/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add note again anyway" })).toBeTruthy();
    expect((screen.getByLabelText("New note") as HTMLTextAreaElement).value).toBe("Send quote");
  });

  it("Share with a colleague stays on screen and says the share may have gone through", async () => {
    let shareReads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string }) => {
      if (u === "/api/team") return json({ members: [{ id: "me", full_name: "Me" }, { id: "t1", full_name: "Tia" }] });
      if (init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      shareReads++;
      return shareReads === 1 ? json({ shares: [] }) : Promise.reject(new TypeError("Failed to fetch"));
    }));
    render(<ShareWithColleague sessionId="s1" repId="rep" />);
    fireEvent.click(await screen.findByRole("button", { name: "Share this call" }));
    fireEvent.change(await screen.findByLabelText("Who"), { target: { value: "t1" } });
    await screen.findByRole("option", { name: "Tia" });
    fireEvent.change(screen.getByLabelText("Who"), { target: { value: "t1" } });
    fireEvent.click(screen.getByRole("button", { name: /Share$/ }));
    await waitFor(() => expect(shareReads).toBe(2));
    expect(await screen.findByText(/may have gone through/, {}, { timeout: 500 })).toBeTruthy();
    expect((screen.getByLabelText("Who") as HTMLSelectElement).value).toBe("t1");
    expect(screen.getByText(/last refresh of your shares did not finish/)).toBeTruthy();
  });
});
