// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";

/**
 * A refused read of the team passwords says the route's own sentence (supervisor round 5: the lines never said why),
 * and a signed-out read says to sign in again rather than "Not authenticated." beside a Try again that cannot work.
 */
const res = (status: number, body: unknown) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
const PW = { id: "p1", title: "Spring team", secret: "Spring-Team-2026!", created_at: "2026-12-01T00:00:00Z" };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Team passwords: why a read failed", () => {
  it("a refused first read says the route's sentence; a bare failure after it says only that it did not load", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(() => (++reads === 1 ? res(403, { error: "Only an admin can see team passwords." }) : Promise.reject(new TypeError("Failed to fetch")))));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    expect(await screen.findByText("Couldn't load the team passwords: Only an admin can see team passwords.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    expect(screen.getByText(/^Couldn't load the team passwords\./)).toBeTruthy();
    expect(screen.queryByText(/Only an admin/)).toBeNull();
  });
  it("a signed-out first read says to sign in again", async () => {
    vi.stubGlobal("fetch", vi.fn(() => res(401, { error: "Not authenticated." })));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    expect(await screen.findByText(/Couldn't load the team passwords: Your sign-in has ended\. Sign in again\./)).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
  });
  it("a refused reload after a delete keeps the list and says the route's sentence", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return res(500, {});
      return ++reads === 1 ? res(200, { passwords: [PW] }) : res(403, { error: "Only an admin can see team passwords." });
    }));
    render(<TeamPasswordsDialog open onClose={() => {}} />);
    fireEvent.click(await screen.findByTitle("Delete"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const notice = await screen.findByText(/Only an admin can see team passwords\. What is shown is from the last load/);
    expect(notice.textContent).not.toContain("Couldn't refresh the list");
    expect(screen.getByText("Spring team")).toBeTruthy();
  });
});
