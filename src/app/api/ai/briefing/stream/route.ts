import { NextRequest, NextResponse } from "next/server";
import { runBrainStream } from "@/lib/brain";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { LlmError } from "@/lib/llm/errors";
import { coerceJsonText } from "@/lib/llm/coerceJson";

/**
 * Streaming variant of the daily-questions briefing.
 *
 * Returns a text/event-stream with three event types:
 *   - event: delta     data: { text: "..." }      // append to the buffer
 *   - event: gate      data: { suppressed: true, reason: "..." }
 *   - event: done      data: { provider, model, parsed?: object }
 *   - event: error     data: { error, kind?, provider? }
 *
 * The "delta" events stream raw JSON text from the model (since we request
 * JSON mode). The client buffers them and renders a partial-parse on the way,
 * then a clean parse on the final `done` event.
 */

// Per TT.md A21 audit MED finding — the canonical prompt lives in
// claude.ts so this surface and the non-streaming generateDailyQuestions
// can't drift apart. Both surfaces serve the §3.3 "surface, don't
// overtake" briefing; a single source of truth is the right shape.
import { DAILY_QUESTIONS_SYSTEM_PROMPT as SYSTEM_PROMPT } from "@/lib/claude";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { BRIEFING_MAX_PROMPT_CHARS } from "@/lib/briefing/context";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { claimAiRunStream } from "@/lib/api/aiRunStreamClaim";
import { briefingRunKey } from "@/lib/api/webRunKeys";

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "briefing-stream", windowMs: 60_000, max: 10 });
  if (limited) return limited;

  const body = await readJsonObject(req).catch(() => ({}));
  const context = JSON.stringify(body, null, 2);
  // The whole body becomes the prompt, so bound it as the non-streaming route does (audit 2026-12-15: this one had
  // no cap). The dashboard shapes it with briefingContext, which stays under this.
  if (context.length > BRIEFING_MAX_PROMPT_CHARS) {
    return new Response(JSON.stringify({ error: "Too much context for one briefing." }), {
      status: 413,
      headers: { "Content-Type": "application/json" },
    });
  }
  const auth = await getCurrentAuthContext();
  const companyId = auth?.companyId ?? null;

  // Per TT.md A21 audit (2026-06-18) HIGH finding — until this fix, when
  // companyId was undefined (demo mode, incomplete onboarding, or auth
  // gap) the route fell through to a direct llmStream call that bypassed
  // the §3.4 control gate entirely. That made the constitutional gate
  // skippable by any unauthenticated context. Honest fix: require a
  // company id. The briefing is per-team; a context-less briefing has
  // no §3.4 baseline to honor.
  if (!auth || !companyId) {
    return new Response(
      JSON.stringify({
        error:
          "Briefing requires a signed-in user with a company. The §3.4 control gate is per-team and can't be evaluated without one.",
      }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  // One paid briefing at a time per person and context (sweep 2026-12-26): the briefing is never saved, so a second
  // press while the first was still streaming found nothing and paid again. It now gets the 409 busy answer. The claim
  // is held for the whole stream and given back in the stream's finally (claimAiRunStream), not when the Response
  // returns, which is at once.
  const hold = await claimAiRunStream({ key: briefingRunKey(auth.userId, context), companyId, maxDurationSeconds: maxDuration, label: "ai/briefing/stream" });
  if (hold instanceof NextResponse) return hold;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(sse(event, data)));

      try {
        try {
          let collected = "";

          const gen = runBrainStream({ engine: "ai_briefing",
            companyId,
            basePrompt: SYSTEM_PROMPT,
            messages: [
              {
                role: "user",
                content: `Surface today's open questions and uncertainties from this company data:\n\n${context}`,
              },
            ],
            maxTokens: 700,
            expectJson: true,
          });
          let next = await gen.next();
          while (!next.done) {
            const delta: string = next.value;
            collected += delta;
            send("delta", { text: delta });
            next = await gen.next();
          }
          // The paid run is over: the claim is given back before the last event, so a press the moment the screen frees
          // its button is never told the run is still going.
          await hold.release();
          const gate = next.value.gate;
          if (next.value.suppressed) {
            // consume the verdict, don't re-derive the gate (§2.2/AMD-010)
            send("gate", { suppressed: true, reason: gate.reason });
            send("done", { suppressed: true });
            controller.close();
            return;
          }

          let parsed: unknown = null;
          try {
            // coerceJsonText: the STREAM path doesn't get llmCall's expectJson coercion, and llmStream's
            // Anthropic failover returns un-enforced JSON that may arrive fenced/prose-wrapped — extract it
            // so the briefing isn't silently blanked (parsed:null) whenever we fall back off DeepSeek.
            parsed = JSON.parse(coerceJsonText(collected));
          } catch {
            /* fall through; client may still be useful with partial parse */
          }
          send("done", { parsed });
          controller.close();
        } catch (err) {
          await hold.release();
          if (err instanceof LlmError) {
            send("error", {
              error: llmPublicMessage(err),
              kind: err.kind,
            });
          } else {
            console.error("[ai/briefing/stream] non-LLM stream failure:", err);
            send("error", {
              error: "Couldn't generate the briefing.",
            });
          }
          controller.close();
        }
      } finally {
        await hold.release();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // disable proxy buffering for nginx-like setups
    },
  });
}
