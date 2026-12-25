// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Supervisor round 32: an add that went in cleared the whole form, including a name typed while it saved. Only a form
 * still holding the person who was added is cleared.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import RosterPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("adding staff while the form changes", () => {
  it("keeps a name typed while the add saved, and clears an untouched one", async () => {
    let release: () => void = () => {};
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts += 1;
        if (posts === 1) await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }
      return new Response(JSON.stringify({ employees: [] }), { status: 200 });
    }));
    render(<RosterPage />);
    const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Ana Lopez" } });
    fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
    await waitFor(() => expect(posts).toBe(1));
    fireEvent.change(name, { target: { value: "Ben Ito" } });
    await act(async () => { release(); });
    await new Promise((r) => setTimeout(r, 20));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Ben Ito");
    fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
    await waitFor(() => expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(""));
  });
});
