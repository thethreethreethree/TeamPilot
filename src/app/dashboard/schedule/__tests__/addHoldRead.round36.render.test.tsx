// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 36, D5: the add hold stored "the list could not be read again" once and kept saying it after a Retry
 * read the roster. The "could not be read" part now follows the latest read.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import RosterPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const roster = () => new Response(JSON.stringify({ employees: [{ id: "e0", name: "Bob Ray", role: null, skills: [], maxHoursWeek: null, status: "active" }] }), { status: 200 });

describe("the add hold after a Retry (round 36)", () => {
  it("says the list was read once a Retry reads it", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2) throw new TypeError("Failed to fetch");
      return roster();
    }));
    render(<RosterPage />);
    await screen.findByText("Bob Ray");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana Lopez" } });
    fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
    expect(await screen.findByText(/Ana Lopez may have been added, and the list could not be read again/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("The server did not answer, and the list below, read again, does not show a new Ana Lopez, so they were probably not added. Press Add staff again anyway to add them.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
