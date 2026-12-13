import { describe, it, expect } from "vitest";
import { whitespace } from "../whitespace";

/** Whitespace (C-ACCT-22): the company's own product lines, each Bought / Open / Tried / Not yet offered on one account. */
const d = (status: string, productLine: string | null) => ({ status, productLine });

describe("whitespace", () => {
  it("sorts each catalog line into its best state on the account; the rest is whitespace", () => {
    const all = [d("open", "Fiber"), d("won", "TV"), d("lost", "Voice"), d("open", "Security"), d("won", "Mobile")];
    const acct = [d("won", "fiber"), d("open", "Fiber"), d("open", "TV"), d("lost", "Voice"), d("lost", "TV")];
    expect(whitespace(acct, all)).toEqual({ bought: ["Fiber"], open: ["TV"], tried: ["Voice"], untried: ["Mobile", "Security"], unlabelled: 0, catalog: 5 });
  });
  it("deals with no product line are counted apart, never hidden as whitespace", () => {
    expect(whitespace([d("won", null), d("open", " ")], [d("open", "Fiber")])).toEqual({ bought: [], open: [], tried: [], untried: ["Fiber"], unlabelled: 2, catalog: 1 });
  });
  it("no product lines anywhere: an empty catalog", () => {
    expect(whitespace([d("won", null)], [d("won", null)])).toMatchObject({ catalog: 0, untried: [] });
  });
});
