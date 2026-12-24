// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Signed out on /extension/connect (founder report 2026-12-24): "Sign in" used to return to /extension/connect
 * without the extension's id, so after signing in nothing could be handed to the extension and the person was left
 * with the copy-paste fallback. The whole query string now comes back through the sign-in.
 */
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}));
import Page from "../page";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("Connect page, signed out", () => {
  it.each([
    ["?ext=abcdabcdabcdabcdabcdabcdabcdabcd", "/extension/connect?ext=abcdabcdabcdabcdabcdabcdabcdabcd"],
    ["?product=sales&ext=salesidsalesidsalesidsalesidsale", "/extension/connect?product=sales&ext=salesidsalesidsalesidsalesidsale"],
    ["?product=eloguard&ext=pmkppiinkpicmkogmoconkhoilcgmmgb", "/extension/connect?product=eloguard&ext=pmkppiinkpicmkogmoconkhoilcgmmgb"],
  ])("the Sign in link comes back with %s", async (search, back) => {
    window.history.replaceState(null, "", `/extension/connect${search}`);
    render(<Page />);
    const link = (await screen.findByRole("link", { name: "Sign in" })) as HTMLAnchorElement;
    const next = new URL(link.href, "https://elostate.com").searchParams.get("next");
    expect(next).toBe(back);
  });
});
