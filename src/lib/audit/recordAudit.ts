import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The audit log (RSS Phase 8, migration 0284; Gong F31.5): who did what to a recording, a score or an export.
 *
 * ONE writer, so every sensitive route records the same shape and INVARIANT 37 can ask each of them for it.
 * Called AFTER the action has succeeded: the action cannot be taken back, so a failed audit write never turns a
 * success into an error the person would retry (an override applied twice into an append-only table). It is
 * logged loudly instead, and the return value says whether the row landed. Never throws.
 *
 * Writes with the service role: audit_log has no client insert policy, so a client cannot forge an entry.
 */
export const AUDIT_ACTIONS = [
  "score.rescore",
  "score.override",
  "recording.delete",
  "recording.trim",
  "recording.trim_restore",
  "session.export",
  // A manager downloaded one call's audio or transcript (RSS Phase 5, F9.15).
  "session.download",
  "retention.set",
  // A company admin set or turned off the monthly voice practice minutes (0538, D9).
  "voice_practice.set",
  // A company admin changed the transcription vocabulary (0306, Gong F8.9).
  "vocabulary.set",
  // ...and fixed past calls with its "heard as" corrections (2026-11-26, founder picker; a new transcript version each).
  "vocabulary.reapply",
  "erasure.request",
  // ...and downloaded a copy of one customer's data instead (C-SEC-07): the masked hint and counts only.
  "erasure.export",
  "webhook.add",
  "webhook.off",
  // The public read API (Engage plan E3, 0378): an admin made or revoked a key.
  "api_key.create",
  "api_key.revoke",
  // A call created through the API with an "upload" key (Engage plan E6, 0387): which key, for which rep.
  "call.api_upload",
  // A recording nothing referenced, removed by the sweeper (0299; docs/STORAGE-ORPHANS-2026-11-21.md). System actor.
  "recording.orphan_purge",
  // Multi-factor sign-in (2026-11-23): a person turned on / removed an authenticator; an admin reset a member's.
  "mfa.enabled",
  "mfa.removed",
  "mfa.reset",
  // Editable transcripts (0311): the call's rep or their manager corrected one line (a new transcript version).
  "transcript.edit",
  // ...and asked for the AI notes (summary, review, follow-through) to be redone on the corrected words (2026-11-23).
  "transcript.refresh_notes",
  // Per-call access (0336, F3.8): an admin gave / took back one teammate's access to one call; the grantee opened it.
  "call.grant",
  "call.grant_revoke",
  "call.view_granted",
  // Hide-by-phrase (0337, F33.8): an admin added / retired a phrase, or unhid a call.
  "call.hide_phrase_add",
  "call.hide_phrase_retire",
  "call.unhide",
  // Private calls (0418, Phase 15c; F9.19): a rep made one of their calls private, or visible again.
  "call.private",
  "call.unprivate",
  // Customer share links (0399, F9.11): a rep or admin made / revoked a link to a call or clip.
  "call.share_create",
  "call.share_revoke",
  "score.visibility_set",
  "redaction.health_set",
  // Custom redaction terms (0474, C-SEC-15): an admin changed the list. The audit keeps how many, never the words.
  "redaction.terms_set",
  "rep_features.set",
  "competition.create",
  "competition.cancel",
  // 0500 (C-ENAB-41): a teammate commented on a library item. The audit keeps the length, never the words.
  "library.comment",
  // C-PLAT-03: a company admin changed which agent actions are not allowed or always wait for approval.
  "agent_policy.set",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  companyId: string;
  actorId: string | null;
  action: AuditAction;
  objectType: string;
  objectId: string;
  meta?: Record<string, unknown>;
};

export async function recordAudit(admin: SupabaseClient, e: AuditEntry): Promise<boolean> {
  try {
    const { error } = await admin.from("audit_log").insert({
      company_id: e.companyId,
      actor_id: e.actorId,
      action: e.action,
      object_type: e.objectType,
      object_id: e.objectId.slice(0, 200),
      meta: e.meta ?? {},
    });
    if (error) {
      console.error(`[audit] NOT RECORDED ${e.action} ${e.objectType}:${e.objectId} by ${e.actorId}: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[audit] NOT RECORDED ${e.action} ${e.objectType}:${e.objectId} (threw):`, err);
    return false;
  }
}
