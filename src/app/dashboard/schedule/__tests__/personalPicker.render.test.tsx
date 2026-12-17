// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule/personal",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import PersonalPage from "../personal/page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Personal schedule staff picker", () => {
  it("says the staff list failed instead of showing an empty picker", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<PersonalPage />);
    expect(await screen.findByText(/Couldn't load your staff list/)).toBeTruthy();
  });

  it("a loaded roster fills the picker with no warning", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ employees: [{ id: "e1", name: "Ana", status: "active" }] }), { status: 200 })));
    render(<PersonalPage />);
    expect(await screen.findByRole("option", { name: "Ana" })).toBeTruthy();
    expect(screen.queryByText(/Couldn't load your staff list/)).toBeNull();
  });
});
