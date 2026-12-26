import { DIALOGUE_INCOMPLETE, parseDecisionDialogue } from "@/lib/llm/decisionDialogue";
import { NextRequest, NextResponse } from "next/server";
import { proposeDecisionDialogue } from "@/lib/claude";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { readBody, DialogueDecisionSchema } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { decisionDialogueRunKey } from "@/lib/api/webRunKeys";

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "decision-dialogue",
    windowMs: 60_000,
    max: 10,
  });
  if (limited) return limited;

  // Auth gate (audit 2026-07-09): require a signed-in user before the LLM call — an
  // anon caller otherwise drives the model on our bill (middleware doesn't cover
  // /api/*; getCurrentCompanyId returns null, not an error, for anon).
  const _authClient = await createClient();
  const { data: _authData } = await _authClient.auth.getUser();
  if (!_authData?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await readBody(req, DialogueDecisionSchema);
  if (body instanceof NextResponse) return body;

  try {
    const companyId = (await getCurrentCompanyId()) ?? undefined;
    // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
    // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
    if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
    // One paid reply at a time per person and dialogue (sweep 2026-12-26): the reply is never saved by the server, so a
    // second press while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
    const key = decisionDialogueRunKey(_authData.user.id, body);
    return await withAiRunClaim({ key, companyId, maxDurationSeconds: maxDuration, label: "ai/decision-dialogue" }, async () => {
      const r = await proposeDecisionDialogue({ ...body, companyId });
      if (r.suppressed) {
        return NextResponse.json(
          { suppressed: true, reason: r.reason },
          { status: 200 }
        );
      }
      const parsed = parseDecisionDialogue(r.text);
      if (!parsed) return NextResponse.json({ error: DIALOGUE_INCOMPLETE }, { status: 502 });
      return NextResponse.json({ ...parsed, provider: r.provider, model: r.model });
    });
  } catch (err) {
    if (err instanceof LlmError) {
      return NextResponse.json(
        { error: llmPublicMessage(err), kind: err.kind },
        { status: err.kind === "rate_limit" ? 429 : err.status ?? 502 }
      );
    }
    console.error("[ai/decision-dialogue] non-LLM failure:", err);
    return NextResponse.json(
      { error: "Decision dialogue failed." },
      { status: 500 }
    );
  }
}
