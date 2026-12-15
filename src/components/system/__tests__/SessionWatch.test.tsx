// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

const auth = vi.hoisted(() => ({ cb: null as null | ((e: string, s: { user?: { id: string } } | null) => void), unsub: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: typeof auth.cb) => {
        auth.cb = cb;
        return { data: { subscription: { unsubscribe: auth.unsub } } };
      },
    },
  }),
}));
import { SessionWatch, signInPathFor } from "../SessionWatch";

const loc = { pathname: "/dashboard/remote-sales/calls/abc", replace: vi.fn(), reload: vi.fn() };
const real = window.location;
beforeEach(() => {
  auth.cb = null;
  auth.unsub.mockClear();
  loc.replace.mockClear();
  loc.reload.mockClear();
  Object.defineProperty(window, "location", { configurable: true, value: loc });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { configurable: true, value: real });
});

describe("SessionWatch: a tab follows the browser's session", () => {
  it("leaves for sign-in when the session ends in another tab, with no way back to the previous page", () => {
    render(<SessionWatch userId="u1" />);
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledWith("/login");
  });
  it("from Sales Coach, goes to the branded sign-in", () => {
    loc.pathname = "/dashboard/sales-coach/scoreboard";
    render(<SessionWatch userId="u1" />);
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledWith("/sales-coach/login");
    loc.pathname = "/dashboard/remote-sales/calls/abc";
  });
  it("reloads as the new person when someone else signs in, and ignores the same person", () => {
    render(<SessionWatch userId="u1" />);
    auth.cb!("SIGNED_IN", { user: { id: "u1" } });
    auth.cb!("TOKEN_REFRESHED", { user: { id: "u1" } });
    expect(loc.reload).not.toHaveBeenCalled();
    auth.cb!("SIGNED_IN", { user: { id: "u2" } });
    expect(loc.reload).toHaveBeenCalledTimes(1);
  });
  it("does nothing without a signed-in person, and stops listening when it unmounts", () => {
    render(<SessionWatch userId={null} />);
    expect(auth.cb).toBeNull();
    const { unmount } = render(<SessionWatch userId="u1" />);
    unmount();
    expect(auth.unsub).toHaveBeenCalled();
  });
  it("signInPathFor", () => {
    expect(signInPathFor("/dashboard")).toBe("/login");
    expect(signInPathFor("/dashboard/sales-coach")).toBe("/sales-coach/login");
  });
});
