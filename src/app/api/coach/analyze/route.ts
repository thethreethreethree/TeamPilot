import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { proposeCoachPatterns, type CoachLlmHit } from "@/lib/claude";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

/**
 * POST /api/coach/analyze
 *
 * Coach v3 LLM pass — identifies communication patterns the regex
 * cannot read (blame projection in non-canonical forms, hot-state
 * signaling, emotional escalation with novel vocabulary).
 *
 * Constitutional grounding (asset A11, mirror frame):
 *   - The LLM identifies which canonical pattern shape is present
 *     (factual). It does NOT render a verdict.
 *   - Output is constrained to seven pattern IDs; the LLM cannot
 *     invent a new pattern name. The chip surfaces a count + question;
 *     the user judges meaning.
 *   - If the LLM is wrong about a detection, the user dismisses the
 *     chip — dismiss rate per heuristic is the §4 readout signal.
 *
 * Tightly rate-limited (12/minute per user) because each call costs
 * a real LLM round trip. The client only fires after 1.2s of typing
 * inactivity on drafts >= 20 chars, so the per-user steady-state
 * load is well under the limit.
 */

const AnalyzeSchema = z.object({
  draft: z.string().min(6).max(8000),
  recentThread: z.string().max(4000).optional(),
  // v3.2: regex hits the instant detector already surfaced. The LLM
  // renders a verdict on each (confirmed / uncertain / vetoed) +
  // provides a context-specific note. Client passes [] if none.
  regexHits: z
    .array(
      z.object({
        pattern_id: z.string().max(64),
        trigger_excerpt: z.string().max(280),
      })
    )
    .max(10)
    .optional(),
});

const ALLOWED_PATTERN_IDS = new Set<CoachLlmHit["pattern_id"]>([
  "nvc-evaluation",
  "voss-bare-assertion",
  "stone-identity-collision",
  "coach-blame-projection",
  "coach-emotional-escalation",
  "coach-hot-state",
  "coach-aggressive-language",
]);

// LLM route: longer serverless budget than Vercel's short default (this route awaits a blocking LLM call).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "coach-analyze",
    windowMs: 60_000,
    max: 12,
  });
  if (limited) return limited;

  const body = await readBody(req, AnalyzeSchema);
  if (body instanceof NextResponse) return body;

  // Auth gate (audit 2026-07-09): require an authenticated user before the LLM call
  // — anon callers otherwise drive the model on our bill (middleware doesn't cover
  // /api/*; getCurrentCompanyId returns null, not an error, for anon).
  const authClient = await createClient();
  const { data: authData } = await authClient.auth.getUser();
  if (!authData?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  try {
    const companyId = (await getCurrentCompanyId()) ?? undefined;
    // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
    // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
    if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
    const r = await proposeCoachPatterns({
      draft: body.draft,
      recentThread: body.recentThread,
      regexHits: body.regexHits,
      companyId,
    });
    if (r.suppressed) {
      return NextResponse.json(
        { suppressed: true, reason: r.reason, hits: [] },
        { status: 200 }
      );
    }
    // Audit M3 fix (2026-06-12): LLM occasionally returns non-JSON
    // (mid-response cutoff, rate-limit error inlined into text).
    // Previously this threw and the route 500'd; the client then
    // silently fell back to regex-only with no signal that the LLM
    // tried. Now we fall back to `{ hits: [] }` and log so the
    // failure rate is observable in dev.
    let parsed: { hits?: CoachLlmHit[] };
    try {
      parsed = parseJsonReply(r.text) as { hits?: CoachLlmHit[] };
    } catch (parseErr) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[coach/analyze] LLM returned non-JSON; falling back to empty hits.",
          { sample: r.text.slice(0, 200), error: String(parseErr) }
        );
      }
      parsed = { hits: [] };
    }

    // Filter to allowed pattern IDs even if the LLM goes off-script.
    // Constitutional defense: the LLM's vocabulary is constrained at the
    // application layer, not just in the prompt.
    // v3.2: filter against the constrained vocabulary AND validate the
    // verdict + context_note fields. Each filter is defense-in-depth
    // against the LLM going off-script.
    const hits: CoachLlmHit[] = Array.isArray(parsed.hits)
      ? parsed.hits
          .filter(
            (h) =>
              h &&
              typeof h.pattern_id === "string" &&
              ALLOWED_PATTERN_IDS.has(h.pattern_id) &&
              typeof h.trigger_excerpt === "string" &&
              h.trigger_excerpt.length > 0 &&
              ["high", "medium", "low"].includes(h.confidence) &&
              ["confirmed", "uncertain", "vetoed"].includes(h.verdict) &&
              typeof h.context_note === "string" &&
              h.context_note.length > 0 &&
              h.context_note.length <= 400
          )
          // v3.12: validate the new revision_suggestion field. Optional
          // but bounded — if present it must be a non-empty string under
          // 600 chars; if missing the client falls back to citation.suggestion.
          .map((h) => {
            const rs = typeof h.revision_suggestion === "string" ? h.revision_suggestion.trim() : "";
            return {
              ...h,
              revision_suggestion:
                rs.length > 0 && rs.length <= 600 && h.verdict !== "vetoed"
                  ? rs
                  : undefined,
            };
          })
      : [];

    return NextResponse.json({
      hits,
      provider: r.provider,
      model: r.model,
    });
  } catch (err) {
    if (err instanceof LlmError) {
      return NextResponse.json(
        { error: llmPublicMessage(err), kind: err.kind, hits: [] },
        { status: err.kind === "rate_limit" ? 429 : err.status ?? 502 }
      );
    }
    console.error("[coach/analyze] non-LLM failure:", err);
    return NextResponse.json({ error: "Analysis failed.", hits: [] }, { status: 500 });
  }
}
