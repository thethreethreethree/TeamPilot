/**
 * Practice an upcoming call, built from the deal (RSS Phase 14c; Gong F17.12 "Dry run").
 *
 * The practice is put together when the rep asks for it, from what the deal already holds — its stage, its next call,
 * the roles (and job titles) of the people on it, and its brief's standing, risks and next steps — and handed to the
 * roleplay screen. The roleplay route keeps no conversation; the score is recorded under a fixed label (the route's
 * DEAL_RUN_FOCUS, 14c review), so no text from the deal enters the append-only log for legal erasure (§3.1.1) to have
 * to reach. On screen, the deal's, the company's and every contact's name is replaced in the brief's text, and emails,
 * links and long numbers are removed (stripPersonalDetails). A name the deal doesn't hold (someone only mentioned on
 * a call) isn't known here and can remain — the screen says the deal's and contacts' names are replaced, not all names.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { basisSessions, type DealBriefBody } from "./dealBrief";
import { notOpenableBy } from "./briefAccess";
import { stripPersonalDetails } from "@/lib/coach/v5/practiceScenario";

export const PERSONA_MAX = 200;
export const SITUATION_MAX = 600;
export const FOCUS_MAX = 120;

/**
 * The latest brief of a deal that this reader may read: none when any call it quotes is now hidden from them (0411)
 * or one they can't open, such as an earlier rep's call on a deal moved to them (notOpenableBy, review 2026-12-20).
 * The one rule for reading a stored brief — the brief panel and the dry run both use it (§2.2).
 */
export async function readableDealBrief(
  db: SupabaseClient,
  admin: SupabaseClient,
  prospectId: string,
  userId: string,
  basis?: string,
): Promise<{ id: number; basis: string; brief: DealBriefBody; createdAt: string } | null | "missing" | "failed"> {
  let q = db.from("deal_briefs").select("id, basis, brief, created_at").eq("prospect_id", prospectId);
  if (basis !== undefined) q = q.eq("basis", basis);
  const { data, error } = await q.order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    if (["PGRST205", "42P01"].includes(String(error.code))) return "missing";
    console.error(`[deal-brief] read failed deal=${prospectId}: ${error.message}`);
    return "failed";
  }
  if (!data) return null;
  let hidden: Set<string>;
  try {
    hidden = await notOpenableBy(db, admin, userId, basisSessions(String(data.basis)));
  } catch {
    return "failed";
  }
  if (hidden.size) return null;
  return { id: Number(data.id), basis: String(data.basis), brief: data.brief as DealBriefBody, createdAt: String(data.created_at) };
}

const ROLE_WORD: Record<string, string> = { decision_maker: "the decision maker", champion: "a champion for the deal", user: "someone who'd use it day to day", other: "someone else on their side" };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Words that are also given or family names. A person's name part that is one of these is not replaced on its own (the
 * full name still is), so "Will Price" doesn't turn every "price" in the brief into "the customer" (14c review).
 */
const COMMON_WORDS = new Set(
  "will price bill mark hope joy rose may june grant chase frank dean page king young white black green brown long short hill wood stone rich case lane park bell gold love best ward cook baker hunter house field miles sharp sterling summer winter april august ray drew rob sue pat sky rain star ruby faith grace honor".split(" "),
);

/** Words a company name often starts with that are also what a brief talks about. */
const COMPANY_WORDS = new Set("the fiber internet home homes city county first national american united global general north south east west new best smart".split(" "));

/**
 * Every given name replaced (whole words, any case), then emails, links and long numbers removed. Pure.
 *   · kind "person": the full name, then each part of it (two letters or more) unless the part is an everyday word;
 *   · kind "company": the full name, and its first word unless that's an everyday or business word — its other words
 *     ("Fiber", "Co") are often the words the brief is about.
 */
export function scrubNames(text: string, names: Array<{ name: string; as: string; kind?: "person" | "company" }>): string {
  let out = text;
  const swap = (p: string, as: string) => {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(p)}(?![\\p{L}\\p{N}])`, "giu"), as);
  };
  // Full names first, longest first ("Acme Fiber Co" before "Acme"), then the parts.
  const full = [...names].filter((x) => x.name.trim().length >= 2).sort((a, b) => b.name.trim().length - a.name.trim().length);
  for (const n of full) swap(n.name.trim(), n.as);
  for (const n of full) {
    if (n.kind === "company") {
      // Its first word too ("Acme's CFO"), unless it's an everyday or industry word; the rest of its words stay.
      const first = n.name.trim().split(/\s+/)[0]!.replace(/[.,]$/, "");
      if (first.length >= 3 && !COMMON_WORDS.has(first.toLowerCase()) && !COMPANY_WORDS.has(first.toLowerCase())) swap(first, n.as);
      continue;
    }
    for (const p of n.name.trim().split(/\s+/)) {
      const bare = p.replace(/[.,]$/, "");
      if (bare.length >= 2 && !COMMON_WORDS.has(bare.toLowerCase())) swap(bare, n.as);
    }
  }
  return stripPersonalDetails(out);
}

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/** One person the rep can rehearse with (C-ENAB-21 "choice of participant persona"): a label and the persona text. */
export type DryRunPersona = { label: string; persona: string };
export type DryRun = { title: string; persona: string; situation: string; focus: string; personas: DryRunPersona[] };

/** The practice for the deal's next call. Pure. */
export function buildDryRun(args: {
  deal: { name: string | null; organization: string | null; stageLabel: string | null; nextCallDate: string | null };
  contacts: Array<{ name: string; title: string | null; role: string }>;
  brief: DealBriefBody | null;
}): DryRun {
  const names = [
    ...(args.deal.organization ? [{ name: args.deal.organization, as: "their company", kind: "company" as const }] : []),
    ...(args.deal.name ? [{ name: args.deal.name, as: "the customer", kind: "person" as const }] : []),
    ...args.contacts.map((c) => ({ name: c.name, as: "the customer", kind: "person" as const })),
  ];
  const scrub = (t: string) => scrubNames(t, names);
  // The persona: who'll be on the call, by role and title — never by name.
  const people = args.contacts
    .slice()
    .sort((a, b) => (a.role === "decision_maker" ? -1 : 0) - (b.role === "decision_maker" ? -1 : 0))
    .slice(0, 3)
    .map((c) => {
      const title = c.title ? scrub(c.title).slice(0, 60) : "";
      return `${ROLE_WORD[c.role] ?? ROLE_WORD.other}${title ? ` (${title})` : ""}`;
    });
  const stage = args.deal.stageLabel?.trim() ? scrub(args.deal.stageLabel.trim()).slice(0, 60) : null;
  const persona = clip(
    `${people.length ? `On the call: ${people.join("; ")}.` : "The customer you're meeting next."} ${stage ? `The deal is at ${stage}.` : ""} They remember what was said on the earlier calls.`.replace(/\s+/g, " ").trim(),
    PERSONA_MAX,
  );
  // Who to rehearse with (C-ENAB-21): everyone above, or one of them alone — by role and title, never by name, the
  // same scrubbed words. Offered only when there are two or more people to choose between.
  const tail = `${stage ? ` The deal is at ${stage}.` : ""} They remember what was said on the earlier calls.`;
  const personas: DryRunPersona[] =
    people.length >= 2
      ? [
          { label: "Everyone on the call", persona },
          ...people.map((p) => ({ label: p.charAt(0).toUpperCase() + p.slice(1), persona: clip(`On the call: ${p}, alone.${tail}`.replace(/\s+/g, " ").trim(), PERSONA_MAX) })),
        ]
      : [];
  const b = args.brief;
  const parts: string[] = [];
  if (args.deal.nextCallDate) parts.push(`This is the next call, booked for ${args.deal.nextCallDate}.`);
  if (b?.standing) parts.push(`Where it stands: ${scrub(b.standing)}`);
  const risks = (b?.risks ?? []).slice(0, 3).map((p) => scrub(p.text)).filter(Boolean);
  if (risks.length) parts.push(`What worries them: ${risks.join("; ")}.`);
  const next = (b?.next ?? []).slice(0, 3).map((p) => scrub(p.text)).filter(Boolean);
  if (next.length) parts.push(`What this call should move forward: ${next.join("; ")}.`);
  if (!b) parts.push("There's no brief for this deal yet, so the customer will raise the usual questions for this stage.");
  const situation = clip(parts.join(" ").replace(/\s+/g, " ").trim(), SITUATION_MAX);
  const focus = clip(next[0] ?? (stage ? `Moving the deal on from ${stage}` : "Moving the deal to its next step"), FOCUS_MAX);
  const title = clip(`Practice the next call${stage ? ` (${stage})` : ""}`, 120);
  return { title, persona, situation, focus, personas };
}

/**
 * The deal's CURRENT brief for this reader (R20a review): the one written from the deal's calls as they are now (its
 * basis), else the newest one they may read, marked stale. One rule for the brief panel and the step decisions (§2.2):
 * when a call is unlinked and the calls go back to an earlier set, the stored brief for that set is current again, even
 * though a newer row exists — so the panel and the steps route never disagree about which brief decisions belong to.
 */
export async function currentDealBrief(
  db: SupabaseClient,
  admin: SupabaseClient,
  prospectId: string,
  userId: string,
  currentBasis: string,
): Promise<{ id: number; basis: string; brief: DealBriefBody; createdAt: string; stale: boolean } | null | "missing" | "failed"> {
  const exact = await readableDealBrief(db, admin, prospectId, userId, currentBasis);
  if (exact === "missing" || exact === "failed") return exact;
  if (exact) return { ...exact, stale: false };
  const newest = await readableDealBrief(db, admin, prospectId, userId);
  if (newest === "missing" || newest === "failed" || !newest) return newest;
  return { ...newest, stale: newest.basis !== currentBasis };
}
