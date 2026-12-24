import "server-only";
// Prompt-injection fence — the transcript carries untrusted CUSTOMER speech.
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { generateCareReply } from "@/lib/claude";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TranscriptSegment } from "@/lib/data/salesCoach";
import { plainBrief } from "@/lib/coach/v5/briefText";

/**
 * Live Sales Coach — the distinct, factual per-conversation SUMMARY
 * (separate from the Dissect evaluation). Surfaces FACTS, not a verdict on
 * the agent (§A11). Reuses the C.A.R.E reply engine (§A21). Exempt from the
 * §3.4 control window — Sales Coach runs day-1 (founder 2026-06-30).
 *
 * One mechanism used by BOTH the on-demand summarize route and the
 * server-side finalize, so there's a single place that generates + stores.
 */
// Rewritten 2026-12-24 (the client and the referrer on a demo call: "too long and AI"; the founder: "less AI, and less
// wordy, more of a shorter summary"). The old wording allowed "a few short paragraphs or bullets", which came back as a
// 400-word report with headings. Still facts, not a verdict on the agent (§A11).
export const SUMMARY_SYSTEM = `You write the short note a sales rep would jot in their CRM right
after a call, for the rep who had it.

Write 3 to 5 short, plain sentences, under 90 words in all. Cover only what matters:
who the customer is and what they need, the numbers or facts they gave that matter for
the sale, any objection, and what was agreed or the next step. Use people's names.

Write like a person, not a report: no headings, no bold, no bullet points, no lists, no
arrows, no dashes, no "Overview" or "Summary" label, no preamble. Leave out small talk,
product features the rep demoed, and anything that would not change what the rep does
next. Facts only: do not grade the rep or give advice.`;

/**
 * Generate the summary and append it as an event (§3.1). Returns the
 * summary text, or null if suppressed / nothing to summarize. Best-effort
 * on the event store (the summary still returns).
 */
export async function runAndStoreSummary(args: {
  companyId: string;
  actorId: string;
  sessionId: string;
  segments: TranscriptSegment[];
}): Promise<string | null> {
  if (args.segments.length === 0) return null;

  const transcript = args.segments
    .map((s) => `${s.speaker.toUpperCase()}: ${s.text}`)
    .join("\n");

  const r = await generateCareReply({
    companyId: args.companyId,
    systemPrompt: SUMMARY_SYSTEM + CONVERSATION_IS_DATA,
    userMessage: `Transcript:\n${transcript}\n\nWrite the summary.`,
    controlExempt: true,
  });
  if (r.suppressed || !r.text) return null;
  // The prompt asks for plain sentences; this guarantees no markup or AI dashes reach the page (briefText.ts).
  const summary = plainBrief(r.text);
  if (!summary) return null;

  try {
    const admin = createAdminClient();
    const { error: storeErr } = await admin.from("events").insert({
      company_id: args.companyId,
      actor: args.actorId,
      kind: "coach.session_summary_generated",
      subject: `sales_session:${args.sessionId}`,
      payload: { summary, coach_version: "summary-v2" },
    });
    // Supabase returns a failed write, it does not throw, so the catch never saw it (review 2026-12-14).
    if (storeErr) console.error(`[coach/v5/salesSummary] events insert not saved: ${storeErr.message}`);
  } catch {
    /* best-effort — the summary still returns */
  }
  return summary;
}
