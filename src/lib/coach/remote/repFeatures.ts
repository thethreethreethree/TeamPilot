/**
 * Coaching vs Action (founder "Online sales coach revision", 2026-12-13): the rep side of Remote Sales has two modes.
 *
 *   · Action — making calls: Today, Pipeline, Recordings (what Macro Mode on was; profiles.remote_macro_mode_enabled).
 *   · Coaching — getting better: Profile, Recordings, Library, Objections, Role-play, Leaderboard (Macro Mode off, for a rep).
 *
 * Everything else is HIDDEN from reps, never deleted: a company admin shows a feature again after the onboarding call
 * (company_rep_features, 0497). Managers and admins are not changed by this — they keep the full module in Coaching.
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

export type Tab = { href: string; label: string; who: "all" | "manager" | "admin" };

const BASE = "/dashboard/remote-sales";

/** Coaching mode for a rep, in order. Labels are the revision's words. */
export const REP_COACHING_TABS: Tab[] = [
  { href: `${BASE}/profile`, label: "Profile", who: "all" },
  { href: `${BASE}/recordings`, label: "Recordings", who: "all" },
  { href: `${BASE}/library`, label: "Library", who: "all" },
  { href: `${BASE}/objections`, label: "Objections", who: "all" },
  { href: `${BASE}/training`, label: "Role-play", who: "all" },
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
 * The tabs a person sees. Action → the Action tabs for everyone. Coaching → a manager or admin keeps the full module
 * (unchanged); a rep gets the Coaching tabs plus whatever their company shows. Pure.
 */
export function tabsFor(a: { action: boolean; leads: boolean; isAdmin: boolean; shown: RepFeature[]; full: Tab[]; actionTabs: Tab[] }): Tab[] {
  if (a.action) return a.actionTabs;
  if (a.leads) return a.full.filter((t) => t.who === "all" || (t.who === "manager" ? a.leads : a.isAdmin));
  return [...REP_COACHING_TABS, ...a.shown.map((k) => REP_FEATURE_TAB[k])];
}
