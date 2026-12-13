// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AccountWhitespace } from "../AccountWhitespace";

/** Whitespace on the account page (C-ACCT-22). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("AccountWhitespace", () => {
  it("shows what isn't offered yet first, then open, bought and tried; and says how many deals have no line", async () => {
    serve({ bought: ["Fiber"], open: ["TV"], tried: ["Voice"], untried: ["Mobile", "Security"], unlabelled: 1, catalog: 5 });
    render(<AccountWhitespace accountId="a1" />);
    expect(await screen.findByText("Not yet offered")).toBeTruthy();
    const headings = screen.getAllByText(/^(Not yet offered|Open|Bought|Tried, lost)$/).map((e) => e.textContent);
    expect(headings).toEqual(["Not yet offered", "Open", "Bought", "Tried, lost"]);
    expect(screen.getByText("Mobile")).toBeTruthy();
    expect(screen.getByText("1 deal has no product line, so it isn't counted here.")).toBeTruthy();
  });
  it("no product lines yet: says how to add them", async () => {
    serve({ bought: [], open: [], tried: [], untried: [], unlabelled: 0, catalog: 0 });
    render(<AccountWhitespace accountId="a1" />);
    expect(await screen.findByText(/Set a product line on deals/)).toBeTruthy();
  });
  it("everything offered, and a failed read, are each said", async () => {
    serve({ bought: ["Fiber"], open: [], tried: [], untried: [], unlabelled: 0, catalog: 1 });
    render(<AccountWhitespace accountId="a1" />);
    expect(await screen.findByText("Every product line has been offered to this account.")).toBeTruthy();
    cleanup();
    serve({ error: "x" }, 500);
    render(<AccountWhitespace accountId="a1" />);
    expect(await screen.findByText(/Couldn't read this account's product lines/)).toBeTruthy();
  });
});
