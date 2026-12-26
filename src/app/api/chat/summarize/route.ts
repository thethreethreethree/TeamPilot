import { NextRequest, NextResponse } from "next/server";
import { llmStream } from "@/lib/llm";
import { runBrainStream, type ControlGate } from "@/lib/brain";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { LlmError } from "@/lib/llm/errors";
import { llmPublicMessage } from "@/lib/llm/publicMessage";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { claimAiRunStream } from "@/lib/api/aiRunStreamClaim";
import { chatSummarizeRunKey } from "@/lib/api/webRunKeys";

/**
 * POST /api/chat/summarize
 *
 * Summarize a chat topic so far. Output is explicitly framed as "the
 * System's read — confirm or correct" so the human stays the judge of
 * what the conversation actually meant (§3.3).
 *
 * Request body:
 *   { topic: { title, description }, messages: ChatMessage[] }
 *
 * SSE events: delta / gate / done / error.
 */

const SYSTEM_PROMPT = `You are ELOSTATE, summarizing a team-chat topic so far.

Discipline:
- This summary is YOUR READ. The humans in the chat are the source of truth. Frame it as such.
- Do NOT recommend, decide, or assert what should happen next. That's overtaking.
- Stick to what was actually said and what was actually left unresolved.

Output rules:
- Write in markdown, this exact shape:

**Summary so far (System's read — confirm or correct):**
- <fact or position someone in the chat actually stated>
- <fact or position someone actually stated>
- <…3 to 6 bullets total, oldest material first>

**Still unresolved or unclear:**
- <a real open question or disagreement visible in the messages>
- <a real gap in evidence the chat itself has named>

End with one line: *"Please confirm, correct, or replace this read."*

Hard rules:
- No "I recommend", "you should", "the team needs to". State, don't direct.
- No bullets that go beyond what the messages actually said.
- If there's not enough material yet to summarize, say so honestly instead of inventing structure.`;

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
const MAX_PROMPT_CHARS = 100_000;

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "chat-summarize", windowMs: 60_000, max: 8 });
  if (limited) return limited;

  // Auth gate (audit 2026-07-09): require a signed-in user before the LLM call — an
  // anon caller otherwise drives the model on our bill (middleware doesn't cover
  // /api/*; getCurrentCompanyId returns null, not an error, for anon).
  const _authClient = await createClient();
  const { data: _authData } = await _authClient.auth.getUser();
  if (!_authData?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = (await readJsonObject(req).catch(() => ({}))) as {
    topic?: { title?: string; description?: string };
    messages?: Array<{ author?: string; content: string; createdAt?: string }>;
  };

  const messages = body.messages ?? [];
  if (messages.length < 2) {
    return new Response(
      JSON.stringify({ error: "at least 2 messages required to summarize" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const userTurn = [
    body.topic?.title && `Topic: ${body.topic.title}`,
    body.topic?.description && `Description: ${body.topic.description}`,
    "",
    "Messages (oldest first):",
    ...messages.map(
      (m, i) => `  ${i + 1}. ${m.author ?? "?"}: ${m.content}`
    ),
  ]
    .filter(Boolean)
    .join("\n");
  // Prompt size ceiling (review 2026-12-14): the thread arrives from the client, so bound what reaches the model.
  if (userTurn.length > MAX_PROMPT_CHARS) {
    return NextResponse.json(
      { error: "This thread is too long to summarize in one go." },
      { status: 413 }
    );
  }

  const companyId = (await getCurrentCompanyId()) ?? undefined;
  // No company (signed out of a team, or removed): refuse before any paid AI call. Leaving companyId
  // out would skip the §3.4 control gate and bill nobody (review 2026-12-14).
  if (!companyId) return NextResponse.json({ error: "Your account is not on a team." }, { status: 403 });
  // One paid summary at a time per person and thread (sweep 2026-12-26): the summary is never saved, so a second press
  // (or the modal opened again) while the first was still streaming found nothing and paid again. It now gets the 409
  // busy answer. The key hashes the prompt (the topic and every message), so a new message is a new summary. The claim
  // is held for the whole stream and given back in its finally (claimAiRunStream), not when the Response returns.
  const hold = await claimAiRunStream({ key: chatSummarizeRunKey(_authData.user.id, userTurn), companyId, maxDurationSeconds: maxDuration, label: "chat/summarize" });
  if (hold instanceof NextResponse) return hold;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(sse(event, data)));
      try {
        try {
          if (companyId) {
            const gen = runBrainStream({ engine: "chat_summarize",
              companyId,
              basePrompt: SYSTEM_PROMPT,
              messages: [{ role: "user", content: userTurn }],
              maxTokens: 600,
            });
            let next = await gen.next();
            while (!next.done) {
              send("delta", { text: next.value });
              next = await gen.next();
            }
            const gate: ControlGate = next.value.gate;
            if (next.value.suppressed) {
              // consume the verdict, don't re-derive the gate (§2.2/AMD-010)
              send("gate", { suppressed: true, reason: gate.reason });
            }
          } else {
            for await (const delta of llmStream({ attribution: { engine: "chat_summarize", companyId: companyId ?? null, },
              systemPrompt: SYSTEM_PROMPT,
              messages: [{ role: "user", content: userTurn }],
              maxTokens: 600,
            })) {
              send("delta", { text: delta });
            }
          }
          // The paid run is over: the claim goes back before the last event, so a press the moment the screen frees its
          // button is never told the run is still going.
          await hold.release();
          send("done", {});
          controller.close();
        } catch (err) {
          await hold.release();
          if (err instanceof LlmError) {
            send("error", { error: llmPublicMessage(err), kind: err.kind });
          } else {
            console.error("[chat/summarize] non-LLM stream failure:", err);
            send("error", { error: "Couldn't generate a summary." });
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
      "X-Accel-Buffering": "no",
    },
  });
}
