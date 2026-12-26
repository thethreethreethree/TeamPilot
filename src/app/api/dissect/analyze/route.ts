import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import {
  generateConversationDissect, DissectUnavailableError,
  MAX_SOURCE_CHARS,
} from "@/lib/dissect/engine";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { dissectAnalyzeRunKey } from "@/lib/api/webRunKeys";

/**
 * POST /api/dissect/analyze
 *
 * Summarize + dissect a pasted conversation (problem-solving lens). EPHEMERAL —
 * nothing is persisted here; the result lives in the client's per-chat state
 * until the user chooses "Save the topic". Auth-gated + rate-limited; the LLM
 * cost context is the caller's company. Degrades honestly (§3.4): a thin paste
 * returns hasSignal:false, never a fabricated problem.
 */

const Body = z.object({
  content: z.string().min(1).max(MAX_SOURCE_CHARS),
});

// LLM route: longer serverless budget than Vercel's short default (awaits an LLM call via a lib helper).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "dissect-analyze",
    windowMs: 60_000,
    max: 15,
  });
  if (limited) return limited;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const companyId = (await getCurrentCompanyId()) ?? undefined;
  // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
  // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
  if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
  // One paid dissect at a time per person and pasted text (sweep 2026-12-26): it is never saved until Save the topic, so
  // a second press while the first was still being written found nothing and paid again. It now gets the 409 busy answer.
  const key = dissectAnalyzeRunKey(auth.user.id, body.content);
  return withAiRunClaim({ key, companyId, maxDurationSeconds: maxDuration, label: "dissect/analyze" }, async () => {
    let dissect;
    try {
      dissect = await generateConversationDissect({
        companyId,
        sourceText: body.content,
      });
    } catch (e) {
      if (!(e instanceof DissectUnavailableError)) throw e;
      return NextResponse.json({ error: "Dissect couldn't reach the AI. Try again in a moment." }, { status: 502 });
    }
    return NextResponse.json({ dissect });
  });
}
