import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import {
  hasSituation,
  hasUserDiagnosisAndProposal,
} from "@/lib/diagnosis/decisionDialogueGate";

/**
 * PATCH /api/chat/topic-decisions/[id]
 *
 * Save in-progress draft state and/or advance the phase. Used while
 * the user is typing through Situation → Your read, and when they
 * click Continue between phases.
 *
 * Advancement rules (enforced server-side, not just in the UI):
 *   - situation → elicit:   requires situation to be non-empty
 *   - elicit → respond:     not advanced here; that transition is
 *                           owned by /respond which calls the AI
 *   - respond → decide:     allowed once system_response exists
 *
 * Once phase='decided' no patches are accepted; the row is frozen by
 * the table-level trigger.
 */

const PatchSchema = z.object({
  situation: z.string().max(20_000).optional(),
  userDiagnosis: z.string().max(20_000).optional(),
  userProposal: z.string().max(20_000).optional(),
  phase: z.enum(["situation", "elicit", "respond", "decide"]).optional(),
});

const FIELDS_SELECT =
  "id, company_id, topic_id, opened_by, opened_at, phase, situation, user_diagnosis, user_proposal, system_response, chosen_path, chosen_note, decided_at, persisted_decision_id, updated_at";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "topic-decision-save",
    windowMs: 60_000,
    max: 60,
  });
  if (limited) return limited;

  if (!supabaseEnabled) {
    return NextResponse.json(
      { error: "Supabase is not configured." },
      { status: 400 }
    );
  }

  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await readBody(req, PatchSchema);
  if (body instanceof NextResponse) return body;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const { data: row, error: fetchErr } = await supabase
    .from("chat_topic_decisions")
    .select(FIELDS_SELECT)
    .eq("id", id)
    .maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered 404.
  if (fetchErr) {
    console.error(`[chat/topic-decisions/[id]] read failed: ${fetchErr.message}`);
    return NextResponse.json({ error: "Couldn't load this right now. Try again." }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "Dialogue not found." }, { status: 404 });
  }

  // Per TT.md A21 audit (2026-06-18) MED finding — explicit topic-
  // participant gate. RLS catches it at the DB layer, but route-layer
  // check returns a clear 403 and makes the auth boundary auditable
  // instead of silent.
  const { data: participation, error: participationErr } = await supabase
    .from("chat_participants")
    .select("user_id, left_at")
    .eq("topic_id", row.topic_id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing row, a refusal or not-there-yet (review 2026-12-14).
  if (participationErr) throw new Error(`[chat/topic-decisions/[id]] read failed: ${participationErr.message}`);
  // A participant who left is refused here, as the open route does (review 2026-12-14): the update rule requires
  // left_at is null, so without this a leaver ran the paid model and then failed to save.
  if (!participation || participation.left_at) {
    return NextResponse.json(
      {
        error:
          "Not a participant of this topic. Decision dialogues are scoped to topic participants.",
      },
      { status: 403 }
    );
  }

  if (row.phase === "decided") {
    return NextResponse.json(
      { error: "This dialogue is decided and frozen." },
      { status: 409 }
    );
  }

  // Advancement validation. The UI gates the Continue button on the
  // same fields, but a client built to skip the check should still be
  // refused. Re-derive against the patched values, falling back to
  // existing row values for anything the patch didn't touch.
  // §3.3: the person's read is captured BEFORE the System's suggestion. Once a System response exists, the situation,
  // diagnosis and proposal are what the person thought on their own, so a change to them (or a step back to rewrite
  // them) is refused here as well as in the page, which already locks those fields; only a direct request could do it
  // (review 2026-12-17). A save that repeats the same text is not a change and passes (an autosave racing the response).
  if (row.system_response) {
    const changed =
      (body.situation !== undefined && body.situation !== (row.situation ?? "")) ||
      (body.userDiagnosis !== undefined && body.userDiagnosis !== (row.user_diagnosis ?? "")) ||
      (body.userProposal !== undefined && body.userProposal !== (row.user_proposal ?? ""));
    const ORDER = ["situation", "elicit", "respond", "decide"] as const;
    const back = body.phase !== undefined && ORDER.indexOf(body.phase) < ORDER.indexOf(row.phase as (typeof ORDER)[number]);
    if (changed || back) {
      return NextResponse.json(
        { error: "Your read is locked once the System has responded: it records what you thought before its suggestion." },
        { status: 409 }
      );
    }
  }

  const next = {
    situation: body.situation ?? row.situation ?? "",
    user_diagnosis: body.userDiagnosis ?? row.user_diagnosis ?? "",
    user_proposal: body.userProposal ?? row.user_proposal ?? "",
  };
  const targetPhase = body.phase ?? row.phase;

  const draft = {
    situation: next.situation,
    userDiagnosis: next.user_diagnosis,
    userProposal: next.user_proposal,
  };
  if (targetPhase === "elicit" && !hasSituation(draft)) {
    return NextResponse.json(
      { error: "Cannot advance to 'Your read' without a Situation." },
      { status: 400 }
    );
  }
  if (targetPhase === "respond" && !hasUserDiagnosisAndProposal(draft)) {
    return NextResponse.json(
      {
        error:
          "Cannot advance to 'System response' without both diagnosis and proposal.",
      },
      { status: 400 }
    );
  }
  if (targetPhase === "decide" && !row.system_response) {
    return NextResponse.json(
      {
        error:
          "Cannot advance to 'Decide' until the System response has been generated.",
      },
      { status: 400 }
    );
  }

  const patch: Record<string, unknown> = {};
  if (body.situation !== undefined) patch.situation = body.situation;
  if (body.userDiagnosis !== undefined)
    patch.user_diagnosis = body.userDiagnosis;
  if (body.userProposal !== undefined) patch.user_proposal = body.userProposal;
  if (body.phase !== undefined) patch.phase = body.phase;

  const { data: updated, error: updateErr } = await supabase
    .from("chat_topic_decisions")
    .update(patch)
    .eq("id", id)
    .select(FIELDS_SELECT)
    .single();
  if (updateErr || !updated) {
    console.error("[topic-decisions.update] update failed:", updateErr); // CWE-209: log detail, return generic
    return NextResponse.json(
      { error: "Save failed." },
      { status: 500 }
    );
  }

  // Phase advance gets a timeline marker + chain event. Pure draft
  // saves (no phase change) don't — otherwise every keystroke would
  // flood the thread and the chain.
  if (body.phase && body.phase !== row.phase) {
    const labels: Record<typeof body.phase & string, string> = {
      situation: "Situation phase",
      elicit: "Your read phase",
      respond: "System response phase",
      decide: "Decide phase",
    };
    await supabase.from("chat_messages").insert({
      topic_id: row.topic_id,
      company_id: row.company_id,
      author_id: auth.user.id,
      kind: "system",
      body: `Decision Dialogue advanced to: ${labels[body.phase]}`,
    }).then((r) => {
    // Review 2026-12-14: an unchecked timeline marker vanished silently; the decision is saved, so log, do not fail.
    if (r.error) console.error(`[chat/topic-decisions/[id]] timeline marker not saved: ${r.error.message}`);
  });
    await supabase.from("events").insert({
      company_id: row.company_id,
      actor: auth.user.id,
      kind: "decision.phase_entered",
      subject: `chat_topic:${row.topic_id}`,
      payload: {
        decision_id: row.id,
        from_phase: row.phase,
        to_phase: body.phase,
        mode: "in_thread",
      },
    }).then((r) => {
    // Review 2026-12-14: an unchecked measurement event vanished silently; the decision is saved, so log, do not fail.
    if (r.error) console.error(`[chat/topic-decisions/[id]] measurement event not saved: ${r.error.message}`);
  });

    // Asset System v1 — emit asset.file.cited for every @file
    // mention across the patched fields, ONLY on phase advance.
    // Per 2026-06-19 audit Finding #4: verify SELECT access on
    // each file before emitting, so a marker for a file the
    // user can't see doesn't pollute the §4 readout metric.
    try {
      const { extractFileMentions } = await import("@/lib/files/fileMention");
      const cited = new Set<string>();
      for (const text of [
        (updated.situation as string | null) ?? "",
        (updated.user_diagnosis as string | null) ?? "",
        (updated.user_proposal as string | null) ?? "",
      ]) {
        for (const m of extractFileMentions(text)) cited.add(m.fileId);
      }
      const citedIds = [...cited];
      if (citedIds.length > 0) {
        // Batch the visibility + not-deprecated check into ONE query (was an
        // N+1: a SELECT per cited file). RLS still scopes this .in(), so a file
        // the user can't SELECT is excluded — the same guarantee as the old
        // per-file check (2026-06-19 audit Finding #4). Then bulk-insert the
        // citation events (the append-only trigger still fires per row).
        const { data: visibleFiles, error: filesErr } = await supabase
          .from("files")
          .select("id")
          .in("id", citedIds)
          .is("deprecated_at", null);
        // Citation events are learning data; losing them is non-fatal but never silent (review 2026-12-14).
        if (filesErr) console.error("[topic-decisions] cited files read failed; citations not recorded:", filesErr.code, filesErr.message);
        const rows = (visibleFiles ?? []).map((f) => ({
          company_id: row.company_id,
          actor: auth.user.id,
          kind: "asset.file.cited",
          subject: `file:${f.id}`,
          payload: {
            file_id: f.id,
            cited_in: `chat_topic_decision:${id}`,
            cited_in_topic: row.topic_id,
            on_phase_advance_to: body.phase,
          },
        }));
        if (rows.length > 0) {
          const { error: citeErr } = await supabase.from("events").insert(rows);
          if (citeErr) console.error("[topic-decisions] citation events not saved:", citeErr.code, citeErr.message);
        }
      }
    } catch (e) {
      console.error("[topic-decisions] citation recording threw:", e instanceof Error ? e.message : String(e)); // non-fatal
    }
  }

  return NextResponse.json({ row: updated });
}
