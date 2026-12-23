/**
 * Coaching vs Action (founder "Online sales coach revision", 2026-12-13): the rep side of Remote Sales has two modes.
 *
 *   · Action — making calls: Today, Pipeline, Recordings (what Macro Mode on was; profiles.remote_macro_mode_enabled).
 *   · Coaching — getting better: Profile, Recordings, Library, Objections, Role-play, Leaderboard (Macro Mode off, for a rep);
 *     since 2026-12-20 Recordings, Objections and Role-play sit inside a Training tab (COACHING_TRAINING_TABS).
 *
 * Everything else is HIDDEN from reps, never deleted: a company admin shows a feature again after the onboarding call
 * (company_rep_features, 0497). Founder correction 2026-12-16: Coaching shows ONLY these six tabs, for managers and
 * admins too ("it should only be Profile, Recordings, Library, Objections, Roleplay, Leaderboard"); a lead's other
 * features are not deleted but kept behind a "More" switch, collapsed by default ("do not delete the other features
 * but simply make it collapsable" · "collapsed by default"). Before, a lead's bar showed the six while the role loaded
 * and then every tab ("when I refresh it, it shows those updated tabs. But then reverts back to the old version").
 * The keys below mirror 0497's check term for term; a key added here must be added there.
 */
export const REP_FEATURE_KEYS = ["accounts", "engage", "assistant", "search", "documents"] as const;
export type RepFeature = (typeof REP_FEATURE_KEYS)[number];

export const REP_FEATURE_LABEL: Record<RepFeature, string> = {
  accounts: "Accounts and contacts",
  engage: "Engage (email flows)",
  assistant: "Assistant",
  search: "Search calls",
  documents: "Documents",
};

/** Keeps known keys only, once each, in the canonical order. Pure. */
export function parseRepFeatures(v: unknown): RepFeature[] {
  const set = new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return REP_FEATURE_KEYS.filter((k) => set.has(k));
}

/** `group`: a tab that holds sub-tabs (Coaching's Training); it opens its first and is current on any of them. */
export type Tab = { href: string; label: string; who: "all" | "manager" | "admin"; group?: Tab[] };

const BASE = "/dashboard/remote-sales";

/**
 * Coaching mode edits PDF (2026-12-20): "For the tabs, lets simplify it — Profile, Training (Recordings/Gamefilm,
 * Objection, Roleplay), Library, Leaderboard … Add a training tab, then in the training tab have 3 tabs". The three are
 * the same pages as before, now under Training; nothing removed. (The PDF's last line, "Profile, Training, Library,
 * Roleplay", is read as its list above it: Role-play is inside Training and Leaderboard stays, as on 2026-12-13.)
 */
export const COACHING_TRAINING_TABS: Tab[] = [
  { href: `${BASE}/recordings`, label: "Recordings", who: "all" },
  { href: `${BASE}/objections`, label: "Objections", who: "all" },
  { href: `${BASE}/training`, label: "Role-play", who: "all" },
];

/** Coaching mode, in order. Labels are the revisions' words. */
export const REP_COACHING_TABS: Tab[] = [
  { href: `${BASE}/profile`, label: "Profile", who: "all" },
  { href: `${BASE}/recordings`, label: "Training", who: "all", group: COACHING_TRAINING_TABS },
  { href: `${BASE}/library`, label: "Library", who: "all" },
  { href: `${BASE}/scoreboard`, label: "Leaderboard", who: "all" },
];

/** Where each hidden feature's tab goes when a company shows it. */
export const REP_FEATURE_TAB: Record<RepFeature, Tab> = {
  accounts: { href: `${BASE}/accounts`, label: "Accounts", who: "all" },
  engage: { href: `${BASE}/engage`, label: "Engage", who: "all" },
  assistant: { href: `${BASE}/assistant`, label: "Assistant", who: "all" },
  search: { href: `${BASE}/search`, label: "Search", who: "all" },
  documents: { href: `${BASE}/documents`, label: "Documents", who: "all" },
};

/**
 * The manager's own page (Moses's revisions, 2026-12-23: "Action/Coaching for reps. Manager will have a different page
 * where it looks exactly like the D2D one"): the team board, first on a manager's or admin's bar in both modes, and the
 * page they open Remote Sales on. Reps never see it. Before, the board sat on Calls under a collapsed "More", and a
 * manager opened Remote Sales on their own rep Profile ("Right now it's just the rep page").
 */
export const TEAM_TAB: Tab = { href: `${BASE}/team`, label: "Team", who: "manager" };

/** The module's own address opens the mode's first page; Calls under More asks for the start-a-call page itself. */
export const CALLS_VIEW = `${BASE}?view=calls`;

/**
 * The tabs a person sees, and the ones kept behind "More". Action → the Action tabs, nothing more; a manager or admin
 * also has Team first (2026-12-23).
 * Coaching → the Coaching tabs plus whatever the company shows, for every role, so the bar never changes when the role
 * arrives; a manager or admin also gets the rest of the module under More (their role's tabs, minus any already shown).
 * A rep's More is empty: their hidden features stay a company's switch (0497). Pure.
 */
export function tabsFor(a: { action: boolean; leads: boolean; isAdmin: boolean; shown: RepFeature[]; full: Tab[]; actionTabs: Tab[] }): { tabs: Tab[]; more: Tab[] } {
  if (a.action) return { tabs: a.leads ? [TEAM_TAB, ...a.actionTabs] : a.actionTabs, more: [] };
  const repTabs = [...REP_COACHING_TABS, ...a.shown.map((k) => REP_FEATURE_TAB[k])];
  if (!a.leads) return { tabs: repTabs, more: [] };
  const tabs = [TEAM_TAB, ...repTabs];
  const have = new Set(tabs.flatMap((t) => [t.href, ...(t.group ?? []).map((g) => g.href)]));
  const more = a.full
    .filter((t) => (t.who === "all" || (t.who === "manager" ? a.leads : a.isAdmin)) && !have.has(t.href))
    .map((t) => (t.href === BASE ? { ...t, href: CALLS_VIEW } : t));
  return { tabs, more };
}
