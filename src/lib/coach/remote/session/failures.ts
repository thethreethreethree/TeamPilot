import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import type { SessionFailureCode } from "./state";
export { FAILURE_LABEL, type SessionFailureCode } from "./state";

/**
 * The writer of `session_failures` (migration 0275; RSS Phase 1 step 4, Gong F5.9): the closed reason a REMOTE
 * session was not analysed or scored, so a manager sees "No speech heard" instead of a session that silently
 * never became ready.
 *
 * D1 (decided): remote = phone + video. A door session is never recorded here — its failures stay on the Door
 * Log's own surfaces, unchanged.
 *
 * Best-effort, never throws: the caller is already handling the failure; this only makes it visible. One row
 * per (session, reason): a retry that fails the same way again (the drain re-runs) does not stack duplicates, unless
 * the call was coached since that row, when the repeat is a new failure and gets its own time.
 * Before 0275 is applied the table does not exist; that is logged, nothing else.
 */
export async function recordSessionFailure(args: {
  sessionId: string;
  companyId: string;
  /** The session's channel; only phone/video are recorded. Pass it when known to save a read. */
  context?: string | null;
  reason: SessionFailureCode;
  detail?: string | null;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    let context = args.context;
    if (context === undefined) {
      const { data, error: ctxErr } = await admin
        .from("coaching_sessions")
        .select("context")
        .eq("id", args.sessionId)
        .eq("company_id", args.companyId)
        .maybeSingle();
      // Thrown into the catch below (logged), not read as "not a remote call" and skipped (review 2026-12-14).
      if (ctxErr) throw new Error(`context read failed: ${ctxErr.message}`);
      context = (data?.context as string | null) ?? null;
    }
    if (!isRemoteContext(context)) return;

    const { data: existing, error: existErr } = await admin
      .from("session_failures")
      .select("id, created_at")
      .eq("session_id", args.sessionId)
      .eq("company_id", args.companyId)
      .eq("reason_code", args.reason)
      .order("created_at", { ascending: false })
      .limit(1);
    // A failed read would record the same reason twice; logged instead (review 2026-12-14).
    if (existErr) throw new Error(`existing reason read failed: ${existErr.message}`);
    const last = existing?.[0] as { created_at?: string } | undefined;
    if (last) {
      // The same reason again is a new failure when the call was coached after the last one (supervisor 2026-12-21):
      // a call's coaching clears only a failure recorded before it, so a retry that failed the same way after coaching
      // must carry a newer time, or the call reads "Coached" while its latest attempt failed. Readers use each call's
      // latest row only, so the extra row adds no count. A failed read records it: a duplicate is harmless, a hidden
      // failure is not.
      const { data: ev, error: evErr } = await admin
        .from("events")
        .select("created_at")
        .eq("company_id", args.companyId)
        .eq("kind", "coach.dissect_generated")
        .eq("subject", `sales_session:${args.sessionId}`)
        .order("created_at", { ascending: false })
        .limit(1);
      if (evErr) console.error(`[session-failures] coaching read failed session=${args.sessionId}: ${evErr.message}`);
      const coachedAt = (ev?.[0] as { created_at?: string } | undefined)?.created_at;
      const coachedSince = !!evErr || (!!coachedAt && !!last.created_at && coachedAt > last.created_at);
      if (!coachedSince) return;
    }

    const { error } = await admin.from("session_failures").insert({
      session_id: args.sessionId,
      company_id: args.companyId,
      reason_code: args.reason,
      detail: args.detail ?? null,
    });
    if (error) console.error(`[session-failures] not recorded (${args.reason}) session=${args.sessionId}: ${error.message}`);
  } catch (err) {
    console.error(`[session-failures] threw (${args.reason}) session=${args.sessionId}:`, err);
  }
}
