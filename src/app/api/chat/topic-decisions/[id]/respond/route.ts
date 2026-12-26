import { DIALOGUE_INCOMPLETE, parseDecisionDialogue } from "@/lib/llm/decisionDialogue";
import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { rateLimit } from "@/lib/api/rateLimit";
import { proposeDecisionDialogue } from "@/lib/claude";
import { LlmError } from "@/lib/llm/errors";
import { readyForSystemResponse } from "@/lib/diagnosis/decisionDialogueGate";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { topicDecisionRunKey } from "@/lib/coach/remote/askRunKey";

/**
 * POST /api/chat/topic-decisions/[id]/respond
 *
 * Generate the System response for an in-thread Decision Dialogue and
 * advance the row to phase='respond'. Reuses the existing
 * proposeDecisionDialogue helper that the off-thread /api/ai/decision-
 * dialogue route also uses — same model, same shape, same brain gate
 * (§3.4 control window).
 *
 * Pre-condition: the row must have non-empty situation, user_diagnosis,
 * and user_proposal. The PATCH route enforces these for phase
 * advancement; this route re-checks them so a direct caller can't slip
 * an empty dialogue past the System.
 *
 * One response per dialogue (sweep 2026-12-26). A second press, a second tab or a teammate pressing while the first
 * response was being written found nothing saved and paid for a second one, then wrote it over the first and posted a
 * second timeline marker and event. Now: a dialogue that already has its response returns it, and nothing is paid for
 * (the read before it is locked once it exists, so there is no later round to answer); the paid run holds a claim keyed
 * by the dialogue (askRunKey.topicDecisionRunKey), so a press while it runs is a 409 busy answer; the row is read again
 * inside the claim, and the save only fills an empty response, so a run that raced another never writes a second one.
 */

const FIELDS_SELECT =
  "id, company_id, topic_id, opened_by, opened_at, phase, situation, user_diagnosis, user_proposal, system_response, chosen_path, chosen_note, decided_at, persisted_decision_id, updated_at";

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "topic-decision-respond",
    windowMs: 60_000,
    max: 6,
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
    console.error(`[chat/topic-decisions/[id]/respond] read failed: ${fetchErr.message}`);
    return NextResponse.json({ error: "Couldn't load this right now. Try again." }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "Dialogue not found." }, { status: 404 });
  }

  // Per TT.md A21 audit (2026-06-18) MED finding — until this fix,
  // the route relied on RLS alone to gate cross-topic mutations. The
  // PATCH and respond handlers checked auth (signed-in user) but did
  // NOT verify the user is a participant of the parent topic. RLS at
  // the DB layer catches it for company isolation, but an explicit
  // route-layer participant check makes the boundary auditable and
  // returns a clear 403 instead of relying on silent row drop.
  const { data: participation, error: participationErr } = await supabase
    .from("chat_participants")
    .select("user_id, left_at")
    .eq("topic_id", row.topic_id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing row, a refusal or not-there-yet (review 2026-12-14).
  if (participationErr) throw new Error(`[chat/topic-decisions/[id]/respond] read failed: ${participationErr.message}`);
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
  // Already answered: the saved response, and nothing paid for (sweep 2026-12-26).
  if (row.system_response) return NextResponse.json({ row, already: true });
  if (
    !readyForSystemResponse({
      situation: row.situation,
      userDiagnosis: row.user_diagnosis,
      userProposal: row.user_proposal,
    })
  ) {
    return NextResponse.json(
      {
        error:
          "Situation, diagnosis, and proposal must all be filled before the System will respond.",
      },
      { status: 400 }
    );
  }

  return withAiRunClaim({ key: topicDecisionRunKey(row.id), companyId: row.company_id, maxDurationSeconds: maxDuration, label: "topic-decision-respond" }, async () => {
    // Read again inside the claim: a run that ended between the read above and this claim has saved its response.
    const { data: again, error: againErr } = await supabase.from("chat_topic_decisions").select(FIELDS_SELECT).eq("id", id).maybeSingle();
    if (againErr) {
      console.error(`[chat/topic-decisions/[id]/respond] read failed: ${againErr.message}`);
      return NextResponse.json({ error: "Couldn't load this right now. Try again." }, { status: 500 });
    }
    if (again?.system_response) return NextResponse.json({ row: again, already: true });
    try {
      const r = await proposeDecisionDialogue({
        situation: row.situation,
        userDiagnosis: row.user_diagnosis,
        userProposal: row.user_proposal,
        companyId: row.company_id,
      });
      if (r.suppressed) {
        return NextResponse.json(
          { suppressed: true, reason: r.reason },
          { status: 200 }
        );
      }
      // Checked before it is saved: an incomplete reply stored here crashed the card for everyone in the thread.
      const parsed = parseDecisionDialogue(r.text);
      if (!parsed) return NextResponse.json({ error: DIALOGUE_INCOMPLETE }, { status: 502 });

      // Only an empty response is filled: a run that raced another (a claim that could not be made) keeps the first.
      const { data: updated, error: updateErr } = await supabase
        .from("chat_topic_decisions")
        .update({ system_response: parsed, phase: "respond" })
        .eq("id", id)
        .is("system_response", null)
        .select(FIELDS_SELECT)
        .maybeSingle();
      if (!updateErr && !updated) {
        const { data: saved } = await supabase.from("chat_topic_decisions").select(FIELDS_SELECT).eq("id", id).maybeSingle();
        if (saved?.system_response) return NextResponse.json({ row: saved, already: true });
      }
      if (updateErr || !updated) {
        console.error("[topic-decisions.respond] update failed:", updateErr); // CWE-209: log detail, return generic
        return NextResponse.json(
          { error: "Could not save System response." },
          { status: 500 }
        );
      }

      await supabase.from("chat_messages").insert({
        topic_id: row.topic_id,
        company_id: row.company_id,
        author_id: auth.user.id,
        kind: "system",
        body: `System response generated. Engagement → perspective → suggestion now visible in the dialogue card.`,
      }).then((r) => {
      // Review 2026-12-14: an unchecked timeline marker vanished silently; the decision is saved, so log, do not fail.
      if (r.error) console.error(`[chat/topic-decisions/[id]/respond] timeline marker not saved: ${r.error.message}`);
    });

      await supabase.from("events").insert({
        company_id: row.company_id,
        actor: auth.user.id,
        kind: "decision.system_responded",
        subject: `chat_topic:${row.topic_id}`,
        payload: {
          decision_id: row.id,
          provider: r.provider,
          model: r.model,
          mode: "in_thread",
        },
      }).then((r) => {
      // Review 2026-12-14: an unchecked measurement event vanished silently; the decision is saved, so log, do not fail.
      if (r.error) console.error(`[chat/topic-decisions/[id]/respond] measurement event not saved: ${r.error.message}`);
    });

      return NextResponse.json({ row: updated, provider: r.provider, model: r.model });
    } catch (err) {
      if (err instanceof LlmError) {
        return NextResponse.json(
          { error: llmPublicMessage(err), kind: err.kind },
          { status: err.kind === "rate_limit" ? 429 : err.status ?? 502 }
        );
      }
      console.error("[chat/topic-decisions/respond] non-LLM failure:", err);
      return NextResponse.json(
        { error: "Couldn't record the response." },
        { status: 500 }
      );
    }
  });
}
