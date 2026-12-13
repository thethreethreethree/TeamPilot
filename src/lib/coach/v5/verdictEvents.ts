import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The AI coach's own verdicts on the §3.1 chain (review 2026-12-14): coach.message_graded and coach.analyze_returned.
 *
 * The leadership readout counts them as the §3.5 communication-grade mix, and the coach's memory reads them back. They
 * were written through the member's own client, so the events policy (any kind, actor self) also let a member insert
 * a "productive" grade by hand and move their company's mix. The server now writes them, pinned to the caller's
 * company and the caller as actor, and migration 0522 refuses these two kinds from a member's session.
 * Best-effort: a failed write is logged, never thrown, and never stops the response.
 */
export const COACH_VERDICT_KINDS = ["coach.message_graded", "coach.analyze_returned"] as const;
export type CoachVerdictKind = (typeof COACH_VERDICT_KINDS)[number];

export async function writeCoachVerdictEvent(e: {
  companyId: string;
  actorId: string;
  kind: CoachVerdictKind;
  subject: string | null;
  payload: Record<string, unknown>;
}): Promise<boolean> {
  try {
    const { error } = await createAdminClient().from("events").insert({
      company_id: e.companyId,
      actor: e.actorId,
      kind: e.kind,
      subject: e.subject,
      payload: e.payload,
    });
    if (error) {
      console.error(`[coach-verdict] ${e.kind} not recorded: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[coach-verdict] ${e.kind} write threw:`, err);
    return false;
  }
}
