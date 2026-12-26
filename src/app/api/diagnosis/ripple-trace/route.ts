import { NextRequest, NextResponse } from "next/server";
import { traceRipples } from "@/lib/diagnosis/rippleTrace";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { readBody, RippleTraceSchema } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { rippleTraceRunKey } from "@/lib/api/webRunKeys";

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "ripple-trace",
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

  const body = await readBody(req, RippleTraceSchema);
  if (body instanceof NextResponse) return body;

  try {
    const companyId = (await getCurrentCompanyId()) ?? undefined;
    // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
    // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
    if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
    const contextSummary = body.contextSummary ?? "";
    // One paid trace at a time per person and action (sweep 2026-12-26): the trace is never saved by the server, so a
    // second press while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
    const key = rippleTraceRunKey(_authData.user.id, { problemTitle: body.problemTitle, diagnosis: body.diagnosis, candidateAction: body.candidateAction, contextSummary });
    return await withAiRunClaim({ key, companyId, maxDurationSeconds: maxDuration, label: "diagnosis/ripple-trace" }, async () => {
      const ripples = await traceRipples({
        problemTitle: body.problemTitle,
        diagnosis: body.diagnosis,
        candidateAction: body.candidateAction,
        contextSummary,
        companyId,
      });
      return NextResponse.json({ ripples });
    });
  } catch (err) {
    if (err instanceof LlmError) {
      return NextResponse.json(
        { error: llmPublicMessage(err), kind: err.kind },
        { status: err.kind === "rate_limit" ? 429 : err.status ?? 502 }
      );
    }
    console.error("[diagnosis/ripple-trace] non-LLM failure:", err);
    return NextResponse.json({ error: "Ripple-trace generation failed." }, { status: 500 });
  }
}
