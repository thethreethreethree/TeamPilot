import { describe, it, expect } from "vitest";
import { REP_COACHING_TABS, REP_FEATURE_KEYS, TEAM_TAB, parseRepFeatures, tabsFor, type Tab } from "../repFeatures";
import { readFileSync } from "node:fs";

/** Coaching vs Action (2026-12-13 revision): who sees which tabs, and the keys mirror 0497's check (drift guard). */
const B = "/dashboard/remote-sales";
const full: Tab[] = [
  { href: B, label: "Calls", who: "all" },
  { href: `${B}/recordings`, label: "Recordings", who: "all" },
  { href: `${B}/pipeline`, label: "Pipeline", who: "all" },
  { href: `${B}/scoreboard`, label: "Scoreboard", who: "all" },
  { href: `${B}/coaching`, label: "Coaching", who: "manager" },
  { href: `${B}/protection`, label: "Protection", who: "admin" },
];
const actionTabs: Tab[] = [{ href: `${B}/today`, label: "Today", who: "all" }];
const SIX = ["Profile", "Training", "Library", "Leaderboard"]; // 2026-12-20: Recordings, Objections, Role-play inside Training
const labels = (ts: Tab[]) => ts.map((t) => t.label);

describe("tabsFor", () => {
  it("Action is the Action tabs, with nothing under More; a manager or admin has Team first (2026-12-23)", () => {
    expect(tabsFor({ action: true, leads: false, isAdmin: false, shown: ["accounts"], full, actionTabs })).toEqual({ tabs: actionTabs, more: [] });
    expect(tabsFor({ action: true, leads: true, isAdmin: true, shown: [], full, actionTabs })).toEqual({ tabs: [TEAM_TAB, ...actionTabs], more: [] });
  });
  it("Coaching is the same tabs for a rep, a manager and an admin, and a manager's or admin's bar opens with Team", () => {
    expect(labels(tabsFor({ action: false, leads: false, isAdmin: false, shown: [], full, actionTabs }).tabs)).toEqual(SIX);
    for (const [leads, isAdmin] of [[true, false], [true, true]] as const) {
      expect(labels(tabsFor({ action: false, leads, isAdmin, shown: [], full, actionTabs }).tabs)).toEqual(["Team", ...SIX]);
    }
    expect(tabsFor({ action: false, leads: false, isAdmin: false, shown: [], full, actionTabs }).tabs).toEqual(REP_COACHING_TABS);
    expect(TEAM_TAB.href).toBe(`${B}/team`);
  });
  it("a manager's other sections are kept under More by role, none deleted, none twice; Calls asks for itself", () => {
    const m = tabsFor({ action: false, leads: true, isAdmin: false, shown: [], full, actionTabs }).more;
    expect(labels(m)).toEqual(["Calls", "Pipeline", "Coaching"]);
    expect(m[0]!.href).toBe(`${B}?view=calls`);
    expect(labels(tabsFor({ action: false, leads: true, isAdmin: true, shown: [], full, actionTabs }).more)).toEqual(["Calls", "Pipeline", "Coaching", "Protection"]);
  });
  it("Training holds Recordings, Objections and Role-play, opens on Recordings, and none of them reappears under More", () => {
    const t = tabsFor({ action: false, leads: true, isAdmin: true, shown: [], full: [...full, { href: `${B}/objections`, label: "Objections", who: "all" }, { href: `${B}/training`, label: "Training", who: "all" }], actionTabs });
    const training = t.tabs.find((x) => x.label === "Training")!;
    expect(training.href).toBe(`${B}/recordings`);
    expect(labels(training.group!)).toEqual(["Recordings", "Objections", "Role-play"]);
    expect(labels(t.more)).toEqual(["Calls", "Pipeline", "Coaching", "Protection"]);
  });
  it("a rep's More is empty; what the company shows is added to the bar", () => {
    const r = tabsFor({ action: false, leads: false, isAdmin: false, shown: ["engage"], full, actionTabs });
    expect(labels(r.tabs)).toEqual([...SIX, "Engage"]);
    expect(r.more).toEqual([]);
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
