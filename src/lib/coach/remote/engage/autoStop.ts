import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { applyAction, FlowError, replayEnrolment, type Activity, type EnrolAction, type Step } from "./flows";

/**
 * Auto-stop on reply (0478; Gong gap C-ENG-06). When another tool logs an email or message RECEIVED on a deal and names
 * the contact it came from, that contact's running flows on that deal end as "replied" — the same action, and the same
 * state rule (flows.applyAction), as the rep's own "They replied". Only a reply that happened after the person was put
 * in the flow stops it: an older reply arriving late through a sync isn't an answer to this flow.
 * Service role, every read pinned to the company. Never throws: the activity is already logged; the count says how many
 * flows were stopped, null when it couldn't check.
 */
export const REPLY_KINDS = ["email_received", "message_received"] as const;
export const stopsFlow = (kind: string): boolean => (REPLY_KINDS as readonly string[]).includes(kind);

/** Does this reply end an enrolment started at `startedAt`? Only a reply after it started. Pure. */
export const replyAnswersEnrolment = (replyAt: string, startedAt: string): boolean => Date.parse(replyAt) >= Date.parse(startedAt);

export async function stopFlowsOnReply(admin: SupabaseClient, a: { companyId: string; dealId: string; contactId: string; replyAt: string; actorId: string; source: string }): Promise<number | null> {
  try {
    // Every enrolment of this person on this deal, paged (review 2026-12-20): a .limit(100) oldest-first left the newest
    // flows running past 100, with no log line.
    const { data: ens, error } = await fetchAllPagedResult<{ id: string; flow_id: string; created_at: string }>(
      (f, t) => admin.from("engage_enrolments").select("id, flow_id, created_at").eq("company_id", a.companyId).eq("prospect_id", a.dealId).eq("contact_id", a.contactId).order("id").range(f, t),
      { label: "auto-stop enrolments", maxRows: 5_000 },
    );
    if (error) throw new Error(`enrolments: ${error.message}`);
    let stopped = 0;
    for (const en of (ens ?? []) as Array<{ id: string; flow_id: string; created_at: string }>) {
      if (!replyAnswersEnrolment(a.replyAt, en.created_at)) continue;
      const [flow, acts] = await Promise.all([
        admin.from("engage_flows").select("steps").eq("company_id", a.companyId).eq("id", en.flow_id).maybeSingle(),
        // Every activity, paged (review 2026-12-14): a 1000 oldest-first cap could miss a later remove or reply.
        fetchAllPagedResult<{ step_index: number; action: EnrolAction; created_at: string; snooze_until?: string | null }>((f, t) => admin.from("engage_activities").select("id, step_index, action, created_at, snooze_until").eq("company_id", a.companyId).eq("enrolment_id", en.id).order("id").range(f, t), { label: "auto-stop activities", maxRows: 50_000 }),
      ]);
      if (flow.error || acts.error || !flow.data) throw new Error(`flow: ${flow.error?.message ?? acts.error?.message ?? "missing"}`);
      const steps = flow.data.steps as Step[];
      const history: Activity[] = ((acts.data ?? []) as Array<{ step_index: number; action: EnrolAction; created_at: string; snooze_until?: string | null }>).map((x) => ({ stepIndex: x.step_index, action: x.action, createdAt: x.created_at, snoozeUntil: x.snooze_until ?? null }));
      const now = replayEnrolment(steps, en.created_at, history);
      try {
        applyAction(now.state, now.stepIndex, steps.length, "replied");
      } catch (e) {
        if (e instanceof FlowError) continue; // already ended
        throw e;
      }
      const { error: iErr } = await admin.from("engage_activities").insert({
        company_id: a.companyId, enrolment_id: en.id, step_index: now.stepIndex, action: "replied", outcome: null, note: `Reply logged by ${a.source}`, actor_id: a.actorId,
      });
      if (iErr) throw new Error(`stop: ${iErr.message}`);
      stopped += 1;
    }
    return stopped;
  } catch (e) {
    console.error(`[engage auto-stop] failed company=${a.companyId} deal=${a.dealId}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
