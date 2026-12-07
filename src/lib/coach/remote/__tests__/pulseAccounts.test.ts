import { describe, it, expect } from "vitest";
import { briefBases, newestPerAccount, pulseAccounts, PULSE_ACCOUNT_LIMIT, type AccountBriefRow } from "../pulseAccounts";

/** Pulse part 3 (Gong F30.7 weekly recaps): each account's newest brief only, only when the verdict says the reader may see it. */
const row = (id: number, account: string, brief: unknown, basis = "s1:1"): AccountBriefRow => ({ id, account_id: account, basis, brief, created_at: `2026-12-0${(id % 9) + 1}T10:00:00Z` });
const full = { standing: " Keen, waiting on budget. ", happened: [{ text: "Wants SSO" }], risks: [{ text: "Budget" }, { text: "Timing" }, { text: "Third" }], next: [{ text: "Send quote" }] };

describe("account recaps", () => {
  it("keeps each account's newest brief (highest id), newest first", () => {
    const rows = newestPerAccount([row(1, "a", full), row(5, "a", full), row(3, "b", full)]);
    expect(rows.map((r) => [r.account_id, r.id])).toEqual([["a", 5], ["b", 3]]);
  });
  it("the calls each brief read go to the verdict", () => {
    expect(briefBases([row(1, "a", full, "s1:2,s2:1")])).toEqual([["s1", "s2"]]);
  });
  it("shows a brief the verdict allows: standing, two risks, next steps, the account's name", () => {
    const out = pulseAccounts([row(2, "a", full)], [true], new Map([["a", " Acme "]]));
    expect(out).toEqual([{ accountId: "a", name: "Acme", at: row(2, "a", full).created_at, standing: "Keen, waiting on budget.", risks: ["Budget", "Timing"], nextSteps: ["Send quote"] }]);
  });
  it("drops a brief the verdict refuses — never an older one in its place", () => {
    const rows = newestPerAccount([row(1, "a", full), row(2, "a", full)]);
    expect(pulseAccounts(rows, [false], new Map())).toEqual([]);
    expect(pulseAccounts(rows, [], new Map())).toEqual([]);
  });
  it("a brief with nothing to say isn't news; a missing name is null", () => {
    const out = pulseAccounts([row(1, "a", { standing: "  ", risks: [], next: [] }), row(2, "b", { risks: [{ text: "Price" }] })], [true, true], new Map());
    expect(out.map((a) => [a.accountId, a.name, a.standing])).toEqual([["b", null, null]]);
  });
  it("caps the list", () => {
    const rows = Array.from({ length: PULSE_ACCOUNT_LIMIT + 5 }, (_, i) => row(i + 1, `a${i}`, full));
    expect(pulseAccounts(rows, rows.map(() => true), new Map())).toHaveLength(PULSE_ACCOUNT_LIMIT);
  });
});
