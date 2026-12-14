import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { classifyTurnSpeaker } from "@/lib/claude";
import { corpusForPrompt } from "@/lib/coach/v5/corpusForPrompt";

/**
 * POST /api/coach/sales-session/attribute (Live Sales Coach — Increment 2)
 *
 * Content-based speaker attribution for ONE turn: given the recent
 * conversation + the latest utterance, label it salesperson (agent) or
 * prospect (customer) by CONTENT, not voice (founder's hard constraint).
 * Product-aware — it knows what this company sells.
 *
 * Returns { speaker: "agent" | "customer" | null }. On ANY failure
 * (parse, suppression, model error) it returns null, and the caller keeps
 * its provisional alternation label — attribution degrades, the loop never
 * breaks (§3.4).
 */
const Body = z.object({
  latestText: z.string().min(1).max(2000),
  priorSpeaker: z.enum(["agent", "customer", "unknown"]).optional(),
  // Proximity prior from loudness (salesperson wears the mic → louder).
  volumeHint: z.enum(["agent", "customer"]).optional(),
  recentTurns: z
    .array(
      z.object({
        speaker: z.enum(["agent", "customer", "unknown"]),
        text: z.string().max(2000),
      })
    )
    .max(12)
    .optional(),
});

function label(s: "agent" | "customer" | "unknown" | undefined): string {
  return s === "customer"
    ? "prospect"
    : s === "agent"
      ? "salesperson"
      : "unknown";
}

// Longer serverless budget than Vercel's short default: this awaits an in-path LLM
// call (classifyTurnSpeaker) below. Without the ceiling, a model latency spike could
// trip Vercel's default timeout and return a 500 — which would BREAK this route's
// §3.4 guarantee that "on ANY failure it returns null, the loop never breaks" (the
// caller relies on the graceful {speaker:null}, not a 500). A direct @/lib/claude
// importer the earlier maxDuration sweep missed; found by the rateLimit↔maxDuration
// cross-check (§1.2 — the whole class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "sales-coach-attribute",
    windowMs: 60_000,
    max: 240,
  });
  if (limited) return limited;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  // The product-aware signal: what is this company selling?
  // F1 (§1.5/§3.4) — prefer the Sales Coach "Product & brand details" field
  // (0078), the coach's product source. Fall back to the legacy CARE
  // ai_product_context for tenants that never filled it in.
  let product = "a product or service";
  const companyId = await getCurrentCompanyId();
  if (companyId) {
    const corpus = await corpusForPrompt("app/api/coach/sales-session/attribute", companyId, "product");
    let p = corpus?.content?.trim();
    if (!p) {
      const admin = createAdminClient();
      const { data } = await admin
        .from("care_tenant_config")
        .select("ai_product_context")
        .eq("company_id", companyId)
        .maybeSingle();
      p = (data?.ai_product_context as string | null)?.trim() || undefined;
    }
    if (p) product = p.slice(0, 1200);
  }

  const system = `You label who is speaking in a LIVE in-person sales conversation, by CONTENT — what the words MEAN — never by voice or loudness.

The SALESPERSON is selling: ${product}

Decide by WHO WOULD SAY THIS:
- SALESPERSON (the seller): pitches or describes the offering; EXPLAINS or OFFERS to show pricing/detail ("I can show you…", "let me walk you through…", "I'll give you more detail", "how about I show you the pricing"); asks discovery/qualifying questions; handles objections; proposes next steps; speaks as "we/our".
- PROSPECT (the buyer): ASKS to see or learn ("I wanna see the pricing", "can you give me more detail", "how much…", "what about…"); states interest or hesitation ("actually, yes", "I'm not sure"); describes THEIR own situation, needs, or concerns.

KEY ASYMMETRY (this is the usual failure): OFFERING to provide something is the SALESPERSON ("I can give you the detail", "I can show you"); ASKING for it is the PROSPECT ("give me more detail", "show me"). Someone who accepts an offer and asks for more — "yes, and can you tell me more about the product?" — is the PROSPECT.

The previous utterance was the ${label(body.priorSpeaker)}. Speakers usually alternate but NOT always — one person can take two turns, and short backchannels ("mhm", "right") happen. CONTENT decides; alternation is only a weak tiebreaker.
${
  body.volumeHint
    ? `\nWeak acoustic hint: the mic-wearer (usually the salesperson) tends to be louder, so loudness here leans ${label(body.volumeHint)}. But in person this is UNRELIABLE — the prospect is often closer to the mic or speaks up — so use it ONLY to break a genuine tie when the content is truly ambiguous. When the content points one way, FOLLOW THE CONTENT even if the loudness disagrees.\n`
    : ""
}
Respond with ONLY this JSON: {"speaker":"salesperson"} or {"speaker":"prospect"}.`;

  const convo = (body.recentTurns ?? [])
    .map((t) => `${label(t.speaker)}: ${t.text}`)
    .join("\n");
  const user = `Recent conversation:\n${convo || "(start of conversation)"}\n\nLATEST utterance to label:\n"${body.latestText}"`;

  // Instrumented (diagnostic-logging-first): on a null result the caller
  // keeps its provisional label, so we surface WHY it was null — model
  // suppressed? empty product? unparseable output? — into the response so
  // it shows in the agent's console, not swallowed.
  let speaker: "agent" | "customer" | null = null;
  let raw = "";
  let suppressed = false;
  let err = "";
  const productFound = product !== "a product or service";
  try {
    const r = await classifyTurnSpeaker({ systemPrompt: system, userMessage: user, meterCompanyId: companyId });
    suppressed = r.suppressed;
    raw = (r.text ?? "").slice(0, 120);
    if (!r.suppressed && r.text) {
      const json = r.text.match(/\{[\s\S]*\}/)?.[0] ?? r.text;
      const parsed = JSON.parse(json) as { speaker?: string };
      const s = String(parsed?.speaker ?? "").toLowerCase();
      if (s.includes("prospect")) speaker = "customer";
      else if (s.includes("sales")) speaker = "agent";
    }
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  }

  // Debug string (internal flags + error text + raw LLM output) is a dev aid — never ship it to the
  // client in production, where it would leak internals/error details into every attribution response.
  const payload: { speaker: typeof speaker; debug?: string } = { speaker };
  if (process.env.NODE_ENV !== "production") {
    payload.debug = `suppressed=${suppressed} product=${productFound} err=${err || "none"} raw=${JSON.stringify(raw)}`;
  }
  return NextResponse.json(payload);
}
