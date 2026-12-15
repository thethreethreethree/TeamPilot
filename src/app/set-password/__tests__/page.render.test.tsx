// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/**
 * A signed-out visitor (an expired session, or the page opened directly) is sent to sign in and back here, instead of
 * an error after typing a password (2026-12-15). The page no longer calls every first password a shared team one:
 * accounts are also set up for a client with a temporary password.
 */
const nav = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
import SetPasswordPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.replace.mockReset();
});

async function submitWith(status: number) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status })));
  render(<SetPasswordPage />);
  fireEvent.change(screen.getByPlaceholderText("Your new password"), { target: { value: "Str0ng!Pass" } });
  fireEvent.change(screen.getByPlaceholderText("Type it again"), { target: { value: "Str0ng!Pass" } });
  fireEvent.click(screen.getByRole("button", { name: /Set password/ }));
}

describe("Set your password", () => {
  it("signed out: goes to sign in and comes back here", async () => {
    await submitWith(401);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login?next=%2Fset-password"));
  });
  it("says temporary password, not shared team password", () => {
    render(<SetPasswordPage />);
    expect(screen.getByText(/temporary password/)).toBeTruthy();
    expect(screen.queryByText(/shared team password/)).toBeNull();
  });
});
