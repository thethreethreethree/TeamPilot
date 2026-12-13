import { describe, it, expect } from "vitest";
import { REP_COACHING_TABS, REP_FEATURE_KEYS, parseRepFeatures, tabsFor, type Tab } from "../repFeatures";
import { readFileSync } from "node:fs";

/** Coaching vs Action (2026-12-13 revision): who sees which tabs, and the keys mirror 0497's check (drift guard). */
const full: Tab[] = [
  { href: "/a", label: "Calls", who: "all" },
  { href: "/b", label: "Coaching", who: "manager" },
  { href: "/c", label: "Protection", who: "admin" },
];
const actionTabs: Tab[] = [{ href: "/t", label: "Today", who: "all" }];

describe("tabsFor", () => {
  it("Action is the same for everyone", () => {
    expect(tabsFor({ action: true, leads: false, isAdmin: false, shown: ["accounts"], full, actionTabs })).toEqual(actionTabs);
    expect(tabsFor({ action: true, leads: true, isAdmin: true, shown: [], full, actionTabs })).toEqual(actionTabs);
  });
  it("Coaching: a manager keeps the full module by role; an admin also gets admin tabs", () => {
    expect(tabsFor({ action: false, leads: true, isAdmin: false, shown: [], full, actionTabs }).map((t) => t.label)).toEqual(["Calls", "Coaching"]);
    expect(tabsFor({ action: false, leads: true, isAdmin: true, shown: [], full, actionTabs }).map((t) => t.label)).toEqual(["Calls", "Coaching", "Protection"]);
  });
  it("Coaching: a rep gets the Coaching tabs, then what the company shows", () => {
    expect(tabsFor({ action: false, leads: false, isAdmin: false, shown: [], full, actionTabs })).toEqual(REP_COACHING_TABS);
    expect(tabsFor({ action: false, leads: false, isAdmin: false, shown: ["engage"], full, actionTabs }).map((t) => t.label)).toEqual(["Profile", "Recordings", "Library", "Objections", "Role-play", "Leaderboard", "Engage"]);
  });
});

describe("parseRepFeatures and the 0497 drift guard", () => {
  it("keeps known keys once, in order; anything else is dropped", () => {
    expect(parseRepFeatures(["search", "x", "accounts", "search", 3])).toEqual(["accounts", "search"]);
    expect(parseRepFeatures(null)).toEqual([]);
  });
  it("the keys match the migration's check term for term", () => {
    const sql = readFileSync("supabase/migrations/0497_company_rep_features.sql", "utf8");
    const m = /shown <@ array\[([^\]]+)\]/.exec(sql);
    expect(m).toBeTruthy();
    expect(m![1]!.split(",").map((x) => x.trim().replace(/'/g, ""))).toEqual([...REP_FEATURE_KEYS]);
  });
});
