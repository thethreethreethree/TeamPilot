import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { personaResearchCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { hiddenFrom, NO_VIEWER } from "@/lib/coach/remote/hidePhrases";
import { numberedTranscript } from "../followThrough";
import { callsBlock } from "./playbook";
import { loadCallsByIds } from "./dealCalls";
import { loadAccountRecord, loadContactRecord } from "./dealRecord";
import {
  MATCH_RULE,
  PERSONA_CALLS,
  PERSONA_LINES,
  PERSONA_SCAN_MAX,
  PERSONA_SYSTEM,
  parsePersonaResearch,
  personaClaimKey,
  personaMessage,
  prefilterWords,
  sameTitle,
  titleWords,
} from "./personaResearch";

/**
 * Research before you reach out (C-ACCT-12, internal-data version): the reads and the run, for its route.
 *
 *   findCohort — the contact, the contacts with the same title words (MATCH_RULE), their linked calls, all read through
 *                the CALLER's client (contacts', call links' and calls' RLS, the tree, calls hidden from this viewer).
 *                It is a text read across many customers' calls, so any call with a phrase hide or a private mark is
 *                also left out, whoever is reading (hiddenFrom with NO_VIEWER, the strict set). The contact's own calls
 *                are left out too: those are their brief's.
 *   personaGet — free, no AI: the match, the counts, and what the record holds on the person and their account. A
 *                title scan that fails (more than PERSONA_SCAN_MAX contacts with the title's words, or any read error)
 *                no longer hides the record: it answers `scanFailed` with null counts, and the page says so on its own
 *                line (review round 46).
 *   personaPost — on a press only: the newest matched calls, one paid run held by a run claim (a second press while it
 *                runs is a 409 `building`, nothing paid twice), metered as its own engine. Never stored.
 */
export const PERSONA_MAX_S = 90;

type Ctx = { userId: string; companyId: string };
export type Cohort = {
  contact: { id: string; name: string; title: string | null; accountId: string | null };
  /** The contact has no title words, so nobody can match. */
  noTitle: boolean;
  /** Contacts (other than this one) whose title matches, that this viewer can see. */
  people: number;
  /** The matched people's phone/video sales calls this viewer can open, newest first. */
  sessionIds: string[];
  /** A call's id → the matched contacts linked to it. */
  peopleByCall: Record<string, string[]>;
};

type PersonaContact = Cohort["contact"];

/** The contact, through the caller's client: "hidden" when it is not theirs to see. */
export async function readPersonaContact(db: SupabaseClient, cid: string): Promise<PersonaContact | "hidden" | "failed"> {
  const { data: c, error } = await db.from("contacts_current").select("id, name, title, account_id").eq("id", cid).maybeSingle();
  if (error) return "failed";
  if (!c) return "hidden";
  const row = c as { id: string; name: string | null; title: string | null; account_id: string | null };
  return { id: String(row.id), name: row.name?.trim() || "this contact", title: row.title, accountId: row.account_id };
}

export async function findCohort(db: SupabaseClient, cid: string): Promise<Cohort | "hidden" | "failed"> {
  const contact = await readPersonaContact(db, cid);
  if (contact === "hidden" || contact === "failed") return contact;
  return scanCohort(db, contact);
}

/** The people with the same title words, and their calls this viewer can open. "failed" when any read fails. */
export async function scanCohort(db: SupabaseClient, contact: PersonaContact): Promise<Cohort | "failed"> {
  const cid = contact.id;
  const empty: Cohort = { contact, noTitle: false, people: 0, sessionIds: [], peopleByCall: {} };
  if (!titleWords(contact.title).length) return { ...empty, noTitle: true };
  try {
    const words = prefilterWords(contact.title);
    const candidates = await fetchAllPaged<{ id: string; title: string | null }>(
      (f, t) => {
        let q = db.from("contacts_current").select("id, title").neq("id", cid);
        for (const w of words) q = q.ilike("title", `%${w}%`);
        return q.order("id").range(f, t);
      },
      { label: "persona contacts", maxRows: PERSONA_SCAN_MAX },
    );
    const matched = candidates.filter((x) => String(x.id) !== cid && sameTitle(contact.title, x.title)).map((x) => String(x.id));
    if (!matched.length) return empty;
    const links = await fetchAllPagedIn<{ session_id: string; contact_id: string }>(
      matched,
      (chunk, f, t) => db.from("call_contacts_current").select("session_id, contact_id").in("contact_id", chunk).eq("linked", true).order("contact_id").order("session_id").range(f, t),
      { label: "persona call links", maxRows: 50_000 },
    );
    const own = await fetchAllPaged<{ session_id: string }>(
      (f, t) => db.from("call_contacts_current").select("session_id").eq("contact_id", cid).eq("linked", true).order("contact_id").order("session_id").range(f, t),
      { label: "contact's own calls", maxRows: 50_000 },
    );
    const mine = new Set(own.map((x) => String(x.session_id)));
    const ids = [...new Set(links.map((l) => String(l.session_id)))].filter((s) => !mine.has(s));
    if (!ids.length) return { ...empty, people: matched.length };
    const hidden = await hiddenFrom(createAdminClient(), ids, NO_VIEWER);
    const open = ids.filter((s) => !hidden.has(s));
    const sessions = await fetchAllPagedIn<{ id: string; started_at: string; context: string | null; session_kind: string | null }>(
      open,
      (chunk, f, t) => db.from("coaching_sessions").select("id, started_at, context, session_kind").in("id", chunk).order("id").range(f, t),
      { label: "persona calls" },
    );
    const usable = sessions
      .filter((s) => isRemoteContext(s.context) && isSalesCall(s.session_kind ?? "sales"))
      .sort((a, b) => b.started_at.localeCompare(a.started_at) || String(a.id).localeCompare(String(b.id)))
      .map((s) => String(s.id));
    const keep = new Set(usable);
    const peopleByCall: Record<string, string[]> = {};
    for (const l of links) {
      const s = String(l.session_id);
      if (!keep.has(s)) continue;
      const who = (peopleByCall[s] ??= []);
      if (!who.includes(String(l.contact_id))) who.push(String(l.contact_id));
    }
    return { contact, noTitle: false, people: matched.length, sessionIds: usable, peopleByCall };
  } catch (e) {
    console.error(`[persona] cohort read failed ${cid}: ${e instanceof Error ? e.message : String(e)}`);
    return "failed";
  }
}

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });

/**
 * GET: free. The match and its counts, and the record on the person and their account. A failed contact or record read
 * fails it all; a failed title scan answers `scanFailed` with null counts, so the record still shows (review round 46).
 */
export async function personaGet(db: SupabaseClient, cid: string) {
  const contact = await readPersonaContact(db, cid);
  if (contact === "failed") return fail("Couldn't read your calls and record for this research.", 500);
  if (contact === "hidden") return fail("Contact not found.", 404);
  const [cohort, rec, acc] = await Promise.all([
    scanCohort(db, contact),
    loadContactRecord(db, cid),
    contact.accountId ? loadAccountRecord(db, contact.accountId) : Promise.resolve(null),
  ]);
  if (rec === "failed" || acc === "failed") return fail("Couldn't read your calls and record for this research.", 500);
  const scanFailed = cohort === "failed";
  return NextResponse.json({
    title: contact.title,
    noTitle: scanFailed ? false : cohort.noTitle,
    rule: MATCH_RULE,
    ...(scanFailed ? { scanFailed: true } : {}),
    people: scanFailed ? null : cohort.people,
    calls: scanFailed ? null : cohort.sessionIds.length,
    record: {
      contact: rec === "hidden" ? null : rec.text,
      contactLeftOut: rec === "hidden",
      account: acc && acc !== "hidden" ? acc.text : null,
      accountLeftOut: acc === "hidden",
    },
  });
}

/** POST: on a press. The newest matched calls → one claimed, metered run → cited, counted points. Nothing stored. */
export async function personaPost(db: SupabaseClient, ctx: Ctx, cid: string) {
  const cohort = await findCohort(db, cid);
  if (cohort === "failed") return fail("Couldn't read your calls for this research, so nothing was run. Try again.", 500);
  if (cohort === "hidden") return fail("Contact not found.", 404);
  if (cohort.noTitle) return fail(`Add ${cohort.contact.name}'s job title first. The research reads your calls with people who hold the same title.`, 409);
  if (!cohort.sessionIds.length) return fail("There are no calls you can open with people who hold this title yet.", 409);
  const calls = await loadCallsByIds(db, cohort.sessionIds.slice(0, PERSONA_CALLS), { maxCalls: PERSONA_CALLS, maxLines: PERSONA_LINES });
  if (calls === "failed") return fail("Couldn't read your calls for this research, so nothing was run. Try again.", 500);
  if (!calls.length) return fail("The calls with people who hold this title have no transcripts yet.", 409);
  const key = personaClaimKey(ctx.userId, cid, calls);
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: PERSONA_MAX_S, label: "persona-research" }, async () => {
    // A model call that throws is said in a sentence (review round 47): Next answered an empty 500, which the screen
    // must read as "may still be running" and held Run research for about a minute and three quarters. The run has
    // ended here (the claim is given back), so the sentence frees it. 502 or 429, never the provider's own status: its
    // 401 would read as the person being signed out.
    let ai: Awaited<ReturnType<typeof personaResearchCoach>>;
    try {
      ai = await personaResearchCoach({
        companyId: ctx.companyId,
        systemPrompt: PERSONA_SYSTEM + CONVERSATION_IS_DATA,
        userMessage: personaMessage(cohort.contact.title ?? "", callsBlock(calls, numberedTranscript)),
        sessionId: calls[0]!.sessionId,
      });
    } catch (err) {
      if (err instanceof LlmError) return fail(llmPublicMessage(err), err.kind === "rate_limit" ? 429 : 502, { kind: err.kind });
      console.error("[persona-research] run failed:", err);
      return fail("Couldn't run the research, and nothing was kept. Try again.", 500);
    }
    if (ai.suppressed) return fail("The coach isn't answering on this account right now.", 409);
    const research = ai.text.trim() ? parsePersonaResearch(ai.text, calls, cohort.peopleByCall) : null;
    if (!research) return fail("The research didn't come back usable, and nothing was kept. Try again.", 502);
    return NextResponse.json({ research, title: cohort.contact.title, writtenAt: new Date().toISOString() });
  });
}
