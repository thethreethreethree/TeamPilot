import { describe, it, expect } from "vitest";
import { localDayAt, suggestDeal } from "../callDealMatch";

/**
 * C-PLAT-17. Pinned: a name match is whole words on the deal or its organization, never a generic word; the next-call
 * rule uses the rep's day; the deal with the most rules wins and a tie suggests nothing.
 */
const deal = (id: string, name: string | null, organization: string | null = null, nextCallDate: string | null = null) => ({ id, name, organization, nextCallDate });

describe("suggestDeal", () => {
  it("names: the deal or its organization, ignoring case, punctuation and a legal suffix, whole words only", () => {
    expect(suggestDeal({ label: "Betty – ACME, Inc.", day: null }, [deal("a", "Acme")])).toEqual({ id: "a", why: ["name"] });
    expect(suggestDeal({ label: "Northwind discovery", day: null }, [deal("a", "Q1 expansion", "Northwind Traders Ltd"), deal("b", "Northwind")])).toEqual({ id: "b", why: ["name"] });
    expect(suggestDeal({ label: "Acmewidgets call", day: null }, [deal("a", "Acme")])).toBeNull();
    expect(suggestDeal({ label: "Demo", day: null }, [deal("a", "Demo")])).toBeNull();
    expect(suggestDeal({ label: "Intro call with Bo", day: null }, [deal("a", "Bo")])).toBeNull();
    expect(suggestDeal({ label: null, day: null }, [deal("a", "Acme")])).toBeNull();
  });
  it("next call: the deal's booked day equals the call's day", () => {
    expect(suggestDeal({ label: "Weekly", day: "2026-12-13" }, [deal("a", "Acme", null, "2026-12-13"), deal("b", "Zed", null, "2026-12-14")])).toEqual({ id: "a", why: ["next_call"] });
  });
  it("the deal with more rules wins; a tie at the top suggests nothing", () => {
    expect(suggestDeal({ label: "Acme", day: "2026-12-13" }, [deal("a", "Acme", null, "2026-12-13"), deal("b", "Zed", null, "2026-12-13")])).toEqual({ id: "a", why: ["name", "next_call"] });
    expect(suggestDeal({ label: "Weekly", day: "2026-12-13" }, [deal("a", "Acme", null, "2026-12-13"), deal("b", "Zed", null, "2026-12-13")])).toBeNull();
    expect(suggestDeal({ label: "Acme renewal", day: null }, [deal("a", "Acme"), deal("b", "Other", "Acme")])).toBeNull();
  });
  it("localDayAt: the rep's day from the browser offset; a bad instant is null", () => {
    expect(localDayAt("2026-12-14T01:30:00Z", 480)).toBe("2026-12-13");
    expect(localDayAt("2026-12-13T20:00:00Z", -480)).toBe("2026-12-14");
    expect(localDayAt("nope", 0)).toBeNull();
  });
});
