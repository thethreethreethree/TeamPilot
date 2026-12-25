// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 31: the sentence explaining why Add waits after an add with no answer lived in the shared form
 * error, which a status change clears, so Add stayed off with nothing saying why. It is now drawn from the hold.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import RosterPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const roster = () =>
  new Response(JSON.stringify({ employees: [{ id: "e0", name: "Bob Ray", role: null, skills: [], maxHoursWeek: null, status: "active" }] }), { status: 200 });

describe("the add hold's sentence", () => {
  it("stays while Add is held, through another person's status change", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") throw new TypeError("Failed to fetch");
        if (init?.method === "PATCH") return new Response(JSON.stringify({ ok: true }), { status: 200 });
        return roster();
      }),
    );
    render(<RosterPage />);
    await screen.findByText("Bob Ray");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana Lopez" } });
    fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
    const note = /The server did not answer, so Ana Lopez may have been added/;
    expect((await screen.findByText(note)).getAttribute("role")).toBe("status");
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "…" })).toBeNull());
    expect(screen.getByText(note)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana López" } });
    expect(screen.queryByText(note)).toBeNull();
    expect((screen.getByRole("button", { name: /Add staff/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});
