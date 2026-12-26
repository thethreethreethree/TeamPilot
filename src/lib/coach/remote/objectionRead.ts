import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { objectionReadCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { OBJECTION_SYSTEM, objectionPrompt, parseObjections, type Line } from "./objections";
import { aiRunStaleMs, claimServerRun } from "@/lib/api/aiRunClaim";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { objectionReadRunKey } from "./macroRunKeys";

/**
 * The writer of a call's objections (RSS Phase 18, 0421): one AI read of the call's CURRENT transcript, stored as a read
 * row and one row per objection. Called where the trackers are (generateSessionArtifacts) and by the tracker's "Read
 * recent calls". Phone/video sales calls only.
 *
 * Once per transcript version: a version already read isn't read again (no second bill). An AI that didn't answer, or a
 * failed read or write, records nothing — the call is read on a later run. An answer that came back but can't be used is
 * recorded as 'unusable', so the tracker never counts it as "no objections". Never throws; returns how many objections it
 * stored, 0 when there was nothing to do, null when it couldn't run.
 */
export async function readCallObjections(sessionId: string, client?: SupabaseClient, opts: { onAiRead?: () => void } = {}): Promise<number | null> {
  try {
    const admin = client ?? createAdminClient();
    const { data: s, error: sErr } = await admin.from("coaching_sessions").select("id, company_id, agent_id, context, session_kind").eq("id", sessionId).maybeSingle();
    if (sErr) {
      console.error(`[objectionRead] session read failed session=${sessionId}: ${sErr.message}`);
      return null;
    }
    if (!s || !isRemoteContext(s.context) || !isSalesCall((s.session_kind as string | null) ?? "sales")) return 0;
    const companyId = String(s.company_id);

    const { data: rows, error: lErr } = await fetchAllPagedResult<{ speaker: string; text: string; seq: number; version: number }>(
      (f, t) => admin.from("coaching_transcript_segments_current").select("speaker, text, seq, version").eq("session_id", sessionId).order("seq", { ascending: true }).range(f, t),
      { label: "objection lines" },
    );
    if (lErr) {
      console.error(`[objectionRead] transcript read failed session=${sessionId}: ${lErr.message}`);
      return null;
    }
    const lines: Line[] = (rows ?? []).map((r) => ({ seq: r.seq, speaker: r.speaker === "agent" ? "rep" : r.speaker === "customer" ? "customer" : "unknown", text: r.text }));
    if (!lines.length) return 0; // not transcribed yet: read when the transcript lands
    const version = Math.max(1, Number(rows![0]!.version) || 1);

    const { data: had, error: hErr } = await admin.from("call_objection_reads").select("id").eq("company_id", companyId).eq("session_id", sessionId).eq("transcript_version", version).limit(1);
    if (hErr) {
      console.error(`[objectionRead] read check failed session=${sessionId}: ${hErr.message}`);
      return null;
    }
    if ((had ?? []).length) return 0; // this version is read already
    const base = { company_id: companyId, session_id: sessionId, rep_id: String(s.agent_id), transcript_version: version };
    // The objection rows are written BEFORE the read row, so a read row always means its objections are all stored. A
    // run that stored objections but not the read row (a failed write) is finished here without a second AI read.
    const { count: stored, error: cErr } = await admin.from("call_objections").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("session_id", sessionId).eq("transcript_version", version);
    if (cErr) {
      console.error(`[objectionRead] objection check failed session=${sessionId}: ${cErr.message}`);
      return null;
    }
    if ((stored ?? 0) > 0) return await markRead(admin, base, "read", stored ?? 0, sessionId);
    // The customer never spoke (a no-answer, a voicemail): read, with no objections — recorded, so "Read recent calls"
    // doesn't pick this call again and again (review 2026-12-01). No AI read is needed for that.
    if (!lines.some((l) => l.speaker !== "rep")) return await markRead(admin, base, "read", 0, sessionId);

    // One read of this transcript version at a time, across every server (sweep 2026-12-26): Read recent calls on two
    // servers, or beside the post-call generation, paid for the same call twice. A read another run holds is left to it.
    const release = await claimServerRun({ key: objectionReadRunKey(sessionId, version), companyId, staleMs: aiRunStaleMs(SESSION_RUN_HOLDER_MAX_S), label: "objectionRead" });
    if (!release) return 0;
    try {
      opts.onAiRead?.(); // the caller counts paid reads (Read recent calls stops at its budget)
      const r = await objectionReadCoach({ companyId, systemPrompt: OBJECTION_SYSTEM + CONVERSATION_IS_DATA, userMessage: objectionPrompt(lines), sessionId });
      if (r.suppressed || !r.text.trim()) return 0; // no answer: nothing recorded, read again later
      const found = parseObjections(r.text, lines);
      if (!found) {
        console.error(`[objectionRead] unusable answer session=${sessionId}`);
        return await markRead(admin, base, "unusable", 0, sessionId);
      }
      if (found.length) {
        const { error: oErr } = await admin.from("call_objections").insert(found.map((o) => ({ ...base, category: o.category, seq: o.seq, handled: o.handled })));
        // 23505 (0422's unique index): a concurrent run wrote these first — the read row is still ours to write.
        if (oErr && oErr.code !== "23505") {
          console.error(`[objectionRead] objections write failed session=${sessionId}: ${oErr.message}`);
          return null;
        }
      }
      return await markRead(admin, base, "read", found.length, sessionId);
    } finally {
      await release();
    }
  } catch (err) {
    console.error(`[objectionRead] failed session=${sessionId}:`, err);
    return null;
  }
}

async function markRead(
  admin: SupabaseClient,
  base: { company_id: string; session_id: string; rep_id: string; transcript_version: number },
  status: "read" | "unusable",
  count: number,
  sessionId: string,
): Promise<number | null> {
  const { error } = await admin.from("call_objection_reads").insert({ ...base, status, objection_count: Math.min(count, 30) });
  if (error && error.code !== "23505") {
    console.error(`[objectionRead] read write failed session=${sessionId}: ${error.message}`);
    return null;
  }
  return status === "read" ? count : 0;
}
