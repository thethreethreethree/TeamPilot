import { NextRequest, NextResponse } from "next/server";
import { generateDailyQuestions } from "@/lib/claude";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { BRIEFING_MAX_PROMPT_CHARS } from "@/lib/briefing/context";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
// One cap for both briefing routes (the stream route had none): see briefingContext.
const MAX_PROMPT_CHARS = BRIEFING_MAX_PROMPT_CHARS;

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "briefing", windowMs: 60_000, max: 10 });
  if (limited) return limited;

  // Auth gate (audit 2026-07-09): require a signed-in user before the LLM call — an
  // anon caller otherwise drives the model on our bill (middleware doesn't cover
  // /api/*; getCurrentCompanyId returns null, not an error, for anon).
  const _authClient = await createClient();
  const { data: _authData } = await _authClient.auth.getUser();
  if (!_authData?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  try {
    const body = await readJsonObject(req);
    const context = JSON.stringify(body, null, 2);
    // Prompt size ceiling (review 2026-12-14): the whole body becomes the prompt, so bound it.
    if (context.length > MAX_PROMPT_CHARS) {
      return NextResponse.json({ error: "Too much context for one briefing." }, { status: 413 });
    }
    const companyId = (await getCurrentCompanyId()) ?? undefined;
    // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
    // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
    if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
    const r = await generateDailyQuestions(context, { companyId });
    if (r.suppressed) {
      return NextResponse.json(
        {
          suppressed: true,
          reason: r.reason,
          todaysQuestions: [],
          uncertainties: [],
          thingsWorthNoticing: [],
        },
        { status: 200 }
      );
    }
    const parsed = parseJsonReply(r.text);
    // Only an object can be spread into the reply; an array or a bare value is not a briefing.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      console.error("[ai/briefing] model reply was not an object");
      return NextResponse.json({ error: "The briefing came back in the wrong shape. Please try again." }, { status: 502 });
    }
    return NextResponse.json({ ...(parsed as Record<string, unknown>), provider: r.provider, model: r.model });
  } catch (err) {
    if (err instanceof LlmError) {
      return NextResponse.json(
        { error: llmPublicMessage(err), kind: err.kind },
        { status: err.kind === "rate_limit" ? 429 : err.status ?? 502 }
      );
    }
    console.error("[ai/briefing] non-LLM failure:", err);
    return NextResponse.json(
      { error: "Couldn't generate the briefing." },
      { status: 500 }
    );
  }
}
