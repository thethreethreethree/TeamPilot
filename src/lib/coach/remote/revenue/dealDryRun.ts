/**
 * Practice an upcoming call, built from the deal (RSS Phase 14c; Gong F17.12 "Dry run").
 *
 * The practice is put together when the rep asks for it, from what the deal already holds — its stage, its next call,
 * the roles (and job titles) of the people on it, and its brief's standing, risks and next steps — and handed to the
 * roleplay screen. Nothing new is stored: the roleplay route keeps no conversation, so there is no practice row for
 * legal erasure (§3.1.1) to reach. Names stay out all the same: the deal's, the company's and every contact's name is
 * replaced in the brief's text, and emails, links and long numbers are removed (stripPersonalDetails), so the screen
 * shows roles, not people.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { basisSessions, type DealBriefBody } from "./dealBrief";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { stripPersonalDetails } from "@/lib/coach/v5/practiceScenario";

export const PERSONA_MAX = 200;
export const SITUATION_MAX = 600;
export const FOCUS_MAX = 120;

/**
 * The latest brief of a deal that this reader may read: none when any call it quotes is now hidden from them (0411).
 * The one rule for reading a stored brief — the brief panel and the dry run both use it (§2.2).
 */
export async function readableDealBrief(
  db: SupabaseClient,
  admin: SupabaseClient,
  prospectId: string,
  userId: string,
): Promise<{ basis: string; brief: DealBriefBody; createdAt: string } | null | "missing" | "failed"> {
  const { data, error } = await db.from("deal_briefs").select("basis, brief, created_at").eq("prospect_id", prospectId).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    if (["PGRST205", "42P01"].includes(String(error.code))) return "missing";
    console.error(`[deal-brief] read failed deal=${prospectId}: ${error.message}`);
    return "failed";
  }
  if (!data) return null;
  let hidden: Set<string>;
  try {
    hidden = await hiddenFrom(admin, basisSessions(String(data.basis)), userId);
  } catch {
    return "failed";
  }
  if (hidden.size) return null;
  return { basis: String(data.basis), brief: data.brief as DealBriefBody, createdAt: String(data.created_at) };
}

const ROLE_WORD: Record<string, string> = { decision_maker: "the decision maker", champion: "a champion for the deal", user: "someone who'd use it day to day", other: "someone else on their side" };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every given name (whole words, any case) replaced, then emails, links and long numbers removed. Pure. */
export function scrubNames(text: string, names: Array<{ name: string; as: string }>): string {
  let out = text;
  // Longest first, so "Acme Fiber Co" goes before "Acme".
  for (const n of [...names].filter((x) => x.name.trim().length >= 2).sort((a, b) => b.name.length - a.name.length)) {
    const parts = [n.name.trim(), ...n.name.trim().split(/\s+/).filter((p) => p.length >= 3)];
    for (const p of parts) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(p)}(?![\\p{L}\\p{N}])`, "giu"), n.as);
  }
  return stripPersonalDetails(out);
}

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

export type DryRun = { title: string; persona: string; situation: string; focus: string };

/** The practice for the deal's next call. Pure. */
export function buildDryRun(args: {
  deal: { name: string | null; organization: string | null; stageLabel: string | null; nextCallDate: string | null };
  contacts: Array<{ name: string; title: string | null; role: string }>;
  brief: DealBriefBody | null;
}): DryRun {
  const names = [
    ...(args.deal.organization ? [{ name: args.deal.organization, as: "their company" }] : []),
    ...(args.deal.name ? [{ name: args.deal.name, as: "the customer" }] : []),
    ...args.contacts.map((c) => ({ name: c.name, as: "the customer" })),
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
  return { title, persona, situation, focus };
}
