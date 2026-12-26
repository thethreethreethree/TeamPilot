// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * /l/<token> (C-DEAL-69, 0603; review round 51): the page a buyer opens names who sent it, what it is and the site it
 * opens on, and Continue posts to /l/<token>/open. Opening the page counts nothing (it reads collateral_link_info only).
 */
const st = vi.hoisted(() => ({ data: null as unknown, error: null as null | { message: string }, throws: false, calls: [] as unknown[] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    if (st.throws) throw new Error("down");
    return { rpc: vi.fn(async (fn: string, args: unknown) => (st.calls.push([fn, args]), { data: st.data, error: st.error })) };
  }),
}));

import CollateralLinkPage from "../page";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
const show = async (t: string) => render(await CollateralLinkPage({ params: Promise.resolve({ token: t }) }));

beforeEach(() => {
  st.data = null;
  st.error = null;
  st.throws = false;
  st.calls = [];
});
afterEach(cleanup);

describe("/l/<token> page", () => {
  it("names the company, the collateral and the site, and Continue posts to the open route; nothing is counted", async () => {
    st.data = [{ name: "Pricing deck", company_name: "Acme", link_url: "https://files.example.com/deck.pdf" }];
    const { container } = await show(TOKEN);
    expect(container.textContent).toContain("Acme shared “Pricing deck” with you.");
    expect(container.textContent).toContain("It opens on files.example.com, a site outside EloState.");
    const form = container.querySelector("form")!;
    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe(`/l/${TOKEN}/open`);
    expect(screen.getByRole("button", { name: "Continue to files.example.com" })).toBeTruthy();
    expect(st.calls).toEqual([["collateral_link_info", { p_token: TOKEN }]]);
    // Whose words these are (review round 52).
    expect(container.textContent).toContain("The names above come from the company that sent this. EloState did not write them and has not checked files.example.com.");
  });

  it("the page's referrer policy is same-origin, never no-referrer: under no-referrer Continue's own POST carries Origin null (review round 52)", async () => {
    st.data = [{ name: "Pricing deck", company_name: "Acme", link_url: "https://files.example.com/deck.pdf" }];
    await show(TOKEN);
    // React puts <meta> in the document's head.
    const metas = [...document.querySelectorAll('meta[name="referrer"]')].map((m) => m.getAttribute("content"));
    expect(metas).toEqual(["same-origin"]);
    // The robots rule lives in the /l layout's metadata, not as a second tag beside the root layout's (sweep 2026-12-26).
    expect(document.querySelectorAll('meta[name="robots"]').length).toBe(0);
  });

  it("a token that is not one never reaches the database; an unknown one, or a stored link that is not https, leads nowhere", async () => {
    await show("short");
    expect(screen.getByRole("alert").textContent).toBe("This link does not lead anywhere. Ask the person who sent it for a new one.");
    expect(st.calls).toEqual([]);
    cleanup();
    st.data = [];
    await show(TOKEN);
    expect(screen.getByRole("alert").textContent).toMatch(/^This link does not lead anywhere/);
    cleanup();
    st.data = [{ name: "Pricing deck", company_name: "Acme", link_url: "http://files.example.com/deck.pdf" }];
    await show(TOKEN);
    expect(screen.getByRole("alert").textContent).toMatch(/^This link does not lead anywhere/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a failed or thrown read says to try again and offers no way on", async () => {
    st.error = { message: "down" };
    await show(TOKEN);
    expect(screen.getByRole("alert").textContent).toBe("This link could not be opened just now. Try it again in a minute.");
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    st.error = null;
    st.throws = true;
    await show(TOKEN);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be opened just now/);
  });
});
