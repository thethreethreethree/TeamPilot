import { NextRequest, NextResponse, after } from "next/server";
import { withoutUngivenLinks } from "@/lib/text/links";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { routeNewConversation, listCareMessagesForCustomer } from "@/lib/data/care";
import { notifyAssignedAgentOfCustomerMessage, notifyManagersOfHandoff } from "@/lib/notifications/careNotify";
import {
  getProductContextForTenant,
  getCareTenantConfigByCompanyId,
} from "@/lib/care/config";
import { getActiveKnowledgeForCompany } from "@/lib/care/knowledgeDocs";
import {
  buildCareSystemPrompt,
  buildCareUserMessage,
  detectHandoffSignal,
  stripHandoffSentinel,
  businessGivenText,
} from "@/lib/care/prompt";
import { generateCareReply } from "@/lib/claude";
import { buildRecentTurns } from "@/lib/care/recentTurns";
import { dispatchOutboundEmailReply } from "@/lib/care/email/outbound";
import { detectAutomatedSender } from "@/lib/care/email/automatedSender";
import { HANDOFF_NOTICE } from "@/lib/care/handoverNotice";
import { resolveEmailReplyBody } from "@/lib/care/emailReplyDelivery";
import { LlmError } from "@/lib/llm/errors";
import { constantTimeEqual } from "@/lib/api/constantTime";
import { countSenderAiReplies } from "@/lib/care/senderAiReplies";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/care/inbound/email
 *
 * Phase 4 commit 1 — inbound email ingestion endpoint.
 *
 * Constitutional sources:
 *   - §3.1 — every inbound email creates an append-only event.
 *     external_message_id dedup makes webhook retries §3.1-honest.
 *   - §A16 — composition from day one. The AI first-responder
 *     here is the SAME path as the widget. Coach grades email
 *     agent replies on the same rubric. Co-Pilot drafts email
 *     replies using the same precedent search.
 *   - §A14 — multi-state ingestion verified. Render branches:
 *     unknown tenant, known tenant + new thread, known tenant +
 *     existing thread, duplicate webhook retry. All four
 *     verified before this commit's claim of "shipped."
 *   - §A4 — provider choice (Postmark / SES / SendGrid) is an
 *     uncertainty deferred. This endpoint accepts the Postmark
 *     inbound webhook shape as the baseline because it's the
 *     cleanest schema; other providers can be adapted via a
 *     transform layer once the §4 readout names a preferred
 *     provider.
 *
 * Authentication:
 *   Webhook secret in the X-Care-Webhook-Secret header. Verified
 *   server-side against CARE_INBOUND_EMAIL_SECRET env var. The
 *   secret is set on the provider side when configuring the
 *   webhook URL.
 *
 * Postmark inbound webhook shape (the subset we read):
 *   {
 *     "MessageID": "uuid",
 *     "From": "customer@example.com",
 *     "FromName": "Jane Doe",
 *     "To": "t-abc123@care.elostate.com",
 *     "Subject": "Refund question",
 *     "TextBody": "Hi, I'd like a refund...",
 *     "Headers": [{"Name": "In-Reply-To", "Value": "<...>"},
 *                 {"Name": "References", "Value": "<...>"}],
 *     "MessageStream": "inbound",
 *     "Date": "2026-06-17T12:00:00Z"
 *   }
 */

const PostmarkInboundBody = z.object({
  MessageID: z.string().min(1).max(500),
  From: z.string().email(),
  FromName: z.string().max(400).optional(),
  To: z.string().min(1).max(1000),
  // Postmark's inbound webhook also sends OriginalRecipient — the SINGLE specific
  // address this message was delivered to for THIS webhook. Prefer it over the To
  // HEADER for tenant routing: To can list multiple/reordered recipients, so parsing
  // its first `@` mis-keys (and silently drops) a support email whose tenant address
  // isn't first. OriginalRecipient is unambiguous. Optional + we fall back to To, so a
  // provider/test that omits it behaves exactly as before. (See pickInboundRoutingAddress.)
  OriginalRecipient: z.string().max(1000).optional(),
  Subject: z.string().max(998).optional(),
  TextBody: z.string().min(1).max(50000),
  // Postmark's quote-stripped reply body — just the customer's NEW text, with the
  // quoted prior thread ("On ... wrote:" + the quoted history) removed. We prefer it
  // over TextBody so the AI doesn't (a) re-read + mis-attribute its OWN prior reply
  // quoted back (A39) or (b) pay for the quoted bloat. Optional/empty on a first email
  // (no quote to strip) → we fall back to TextBody. (8h)
  StrippedTextReply: z.string().max(50000).optional(),
  // Bounded like every other field (defense-in-depth — the webhook is secret-
  // gated so only the trusted provider sends, but real emails carry a bounded
  // header set; caps keep a compromised/buggy provider from sending an unbounded
  // payload). Generous vs. real email: message-id headers run well under 4000.
  Headers: z
    .array(
      z.object({
        Name: z.string().max(200),
        Value: z.string().max(4000),
      })
    )
    .max(100)
    .optional()
    .default([]),
  Date: z.string().optional(),
});

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  // ─── 1. Auth — webhook shared secret ────────────────────────
  const expectedSecret = process.env.CARE_INBOUND_EMAIL_SECRET;
  if (!expectedSecret) {
    // Missing env var is a deployment error, not a webhook error.
    // Return 500 so the provider retries — the misconfig is on us.
    return NextResponse.json(
      { error: "Inbound email not configured on the server." },
      { status: 500 }
    );
  }
  const incomingSecret = req.headers.get("x-care-webhook-secret");
  if (!constantTimeEqual(incomingSecret, expectedSecret)) {
    return NextResponse.json(
      { error: "Webhook authentication failed." },
      { status: 401 }
    );
  }

  // ─── 2. Parse + validate webhook body ────────────────────────
  let raw: unknown;
  try {
    raw = await readJsonObject(req);
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 }
    );
  }
  const parsed = PostmarkInboundBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Webhook payload didn't match the expected shape.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }
  const body = parsed.data;
  // 8h (partial): feed the AI the customer's NEW text only — Postmark's StrippedTextReply
  // removes the quoted prior thread — so it never mis-attributes its own quoted-back reply
  // (A39) or pays for the quoted bloat. Fall back to the full TextBody on a first email
  // (nothing to strip). This is used ONLY for the ephemeral LLM prompt; the STORED
  // message-of-record stays the full TextBody (below) — whether to ALSO store the stripped
  // version (store-clean vs store-complete) is a founder decision, because Postmark can
  // rarely over-strip into real content and the record must not silently lose it (§2/§5).
  const customerText = body.StrippedTextReply?.trim() || body.TextBody;

  const admin = createAdminClient();

  // ─── 3. Webhook retry dedup — §3.1 honest ──────────────────
  // If we already have a message with this provider MessageID,
  // return 200 and exit without writing anything. Per §3.1 the
  // record is the source of truth; we never double-insert the
  // same event.
  const { data: existing, error: dedupErr } = await admin
    .from("support_messages")
    .select("id")
    .eq("external_message_id", body.MessageID)
    .maybeSingle();
  // An unread dedup check is not "new": a provider retry would then insert the same email twice. Answer 5xx so
  // the provider retries once the database answers (review 2026-12-14).
  if (dedupErr) {
    console.error(`[care.inbound.email] 503 dedup read failed: ${dedupErr.message}`);
    return NextResponse.json({ error: "Temporarily unavailable." }, { status: 503 });
  }
  if (existing) {
    return NextResponse.json(
      { ok: true, deduped: true, messageId: existing.id },
      { status: 200 }
    );
  }

  // ─── 4. Resolve tenant from the delivered-to address ─────────
  // Route on OriginalRecipient (the single address this webhook was delivered to) when
  // present, else the To header — see pickInboundRoutingAddress for why.
  const localPart = extractLocalPart(pickInboundRoutingAddress(body));
  if (!localPart) {
    return NextResponse.json(
      { error: "Couldn't parse a local part from the To address." },
      { status: 400 }
    );
  }
  const { data: tenant, error: tenantErr } = await admin
    .from("care_tenant_config")
    .select("company_id, active")
    .eq("inbound_email_local_part", localPart)
    .maybeSingle();
  // A failed read is not "unknown tenant": the 200 below tells the provider never to retry, so a customer's
  // email would be dropped on a database blip with no agent ever seeing it (review 2026-12-14).
  if (tenantErr) {
    console.error(`[care.inbound.email] 503 tenant read failed: ${tenantErr.message}`);
    return NextResponse.json({ error: "Temporarily unavailable." }, { status: 503 });
  }
  if (!tenant) {
    // Unknown tenant — log + 200 so the provider doesn't retry
    // forever. Per §A14 this is a verified render branch: it
    // means the inbound address isn't routed to any tenant.
    return NextResponse.json(
      { ok: true, ignored: "tenant_unknown" },
      { status: 200 }
    );
  }
  if (!tenant.active) {
    return NextResponse.json(
      { ok: true, ignored: "tenant_inactive" },
      { status: 200 }
    );
  }

  // ─── 5. Resolve customer ────────────────────────────────────
  // Look up or create a support_customers row keyed on email.
  const customerEmail = body.From.toLowerCase();
  let customerId: string | null = null;
  // Review 2026-12-14: the customer and thread lookups run BEFORE anything about this message is stored, so a failed
  // read answers 503 (as the dedup and tenant reads do) and the provider redelivers it, instead of filing the email
  // under no customer or in a split-off thread.
  const lookupFailed = (what: string, err: { message: string }) => {
    console.error(`[care inbound email] ${what} lookup failed company=${tenant.company_id}: ${err.message}`);
    return NextResponse.json({ error: "Couldn't file this email right now." }, { status: 503 });
  };
  const { data: existingCustomer, error: custErr } = await admin
    .from("support_customers")
    .select("id")
    .eq("company_id", tenant.company_id)
    .eq("email", customerEmail)
    .maybeSingle();
  if (custErr) return lookupFailed("customer", custErr);
  if (existingCustomer) {
    customerId = existingCustomer.id;
  } else {
    const { data: newCustomer, error: insErr } = await admin
      .from("support_customers")
      .insert({
        company_id: tenant.company_id,
        email: customerEmail,
        name: body.FromName ?? null,
        metadata: { source: "email", first_seen: body.Date ?? null },
      })
      .select("id")
      .single();
    if (newCustomer) {
      customerId = newCustomer.id;
    } else if (insErr && insErr.code !== "23505") {
      // Audit 2026-12-15: only the unique race below means the customer exists. Any other failed insert re-read nothing
      // and filed the email under no customer with a 200, so the provider never redelivered it. 503, as the lookups do.
      return lookupFailed("customer create", insErr);
    } else {
      // Insert returned nothing — almost always a concurrent first-email from the
      // SAME customer won the unique(company_id, email) race (23505). Re-select the
      // now-existing row so this email still links to the customer instead of
      // orphaning with customer_id=null.
      const { data: raced, error: racedErr } = await admin
        .from("support_customers")
        .select("id")
        .eq("company_id", tenant.company_id)
        .eq("email", customerEmail)
        .maybeSingle();
      if (racedErr) return lookupFailed("customer re-read", racedErr);
      if (!raced) return lookupFailed("customer re-read", { message: "no row after a duplicate create" });
      customerId = raced.id;
    }
  }

  // ─── 6. Find existing thread, or create new conversation ─────
  // Threading: check In-Reply-To / References headers against
  // existing conversations' external_thread_id. If hit, append
  // the message to that conversation. If miss, create a new
  // email conversation.
  const headerMap = new Map<string, string>();
  for (const h of body.Headers ?? []) {
    headerMap.set(h.Name.toLowerCase(), h.Value);
  }
  const inReplyTo = headerMap.get("in-reply-to");
  const references = headerMap.get("references");
  const threadIdCandidates = [inReplyTo, references]
    .filter((v): v is string => !!v)
    .flatMap((v) => v.split(/\s+/).map((s) => s.trim()).filter(Boolean));
  // This email's own Message-ID too (audit 2026-12-15): a first delivery that created the conversation and then failed
  // to store the message answered 500, the provider redelivered, and the retry (no message yet, so not a duplicate)
  // made a second conversation and left the first empty in the inbox. The retry now finds and fills the first one.
  if (body.MessageID) threadIdCandidates.push(body.MessageID);

  let conversationId: string | null = null;
  // Only the conversation's own customer threads into it (review 2026-12-14): matching on the headers alone let anyone
  // who knew a Message-ID (a CC'd party, a forwarded mail) write into that customer's conversation and reopen it.
  // Anyone else starts a conversation of their own.
  if (threadIdCandidates.length > 0 && customerId) {
    const { data: threadHit, error: threadErr } = await admin
      .from("support_conversations")
      .select("id, status")
      .eq("company_id", tenant.company_id)
      .eq("customer_id", customerId)
      .in("external_thread_id", threadIdCandidates)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (threadErr) return lookupFailed("thread", threadErr);
    if (threadHit) {
      conversationId = threadHit.id;
      // If the conversation had been resolved/closed, reopen it.
      // The customer replying IS a reopen signal per §1.6.
      if (
        threadHit.status === "resolved" ||
        threadHit.status === "closed"
      ) {
        // Review 2026-12-14: unchecked, a failed reopen left the reply on a resolved conversation, out of the agents'
        // open inbox. Not a 500: the provider would redeliver and the message could land twice. One retry, then loud.
        const reopen = () => admin.from("support_conversations").update({ status: "in_conversation" }).eq("id", conversationId!);
        const { error: reopenErr } = (await reopen()).error ? await reopen() : { error: null };
        if (reopenErr) console.error(`[care inbound email] reply could not reopen conv=${conversationId}: ${reopenErr.message}`);
      }
    }
  }

  if (!conversationId) {
    // New email conversation. The thread id we store is the
    // current message's MessageID — subsequent replies will
    // carry it in In-Reply-To.
    const { data: newConv, error: newConvErr } = await admin
      .from("support_conversations")
      .insert({
        company_id: tenant.company_id,
        customer_id: customerId,
        source: "email",
        subject: body.Subject ?? null,
        external_thread_id: body.MessageID,
        ai_responding: true, // Email AI first responder ON.
      })
      .select("id")
      .single();
    if (!newConv) {
      // Logged with the reason (review 2026-12-14): the 500 alone left no trace of why the email was refused.
      console.error(`[care-inbound-email] conversation insert failed company=${tenant.company_id}: ${newConvErr?.message ?? "no row"}`);
      return NextResponse.json(
        { error: "Couldn't create the conversation." },
        { status: 500 }
      );
    }
    conversationId = newConv.id;
    const freshConversationId: string = newConv.id;

    // Phase 5 routing — only for FRESH email threads. Existing
    // threads (the alternative branch above) stay with whichever
    // agent had been working them — re-routing mid-thread would
    // confuse the customer and lose conversation continuity.
    //
    // AWAITED, not fire-and-forget (§3.3/§A21). routeNewConversation
    // sets assigned_agent_id AND flips ai_responding=false on a
    // successful assign. Two steps BELOW read that exact state:
    //   - step 7's notifyAssignedAgentOfCustomerMessage reads
    //     assigned_agent_id (a null read = no push to the agent), and
    //   - step 8's runAiFirstResponder reads ai_responding (a stale
    //     true read = the AI answers over an assigned human, §3.3).
    // Fire-and-forget raced both: the reads landed before routing's
    // write, so a fresh email's assigned agent got NO push and the AI
    // proceeded anyway. Awaiting here (routing still best-effort via
    // .catch) guarantees both reads see the post-routing state. The
    // added latency lands on a machine webhook (Postmark), not a
    // waiting human, so it's free. Do NOT revert to void.
    await routeNewConversation({
      conversationId: freshConversationId,
      companyId: tenant.company_id,
      source: "email",
    }).catch(() => {
      /* routing best-effort — a routing failure must not 500 the webhook */
    });
  }

  // ─── 7. Insert the customer message ──────────────────────────
  // Per TT.md A21 audit (2026-06-18) MED finding F6 — the dedup
  // check at step 3 and this insert form a check-then-insert
  // race. Two concurrent webhook retries (Postmark retries up
  // to 25 times) could both pass the existing-row check before
  // either inserts, then both attempt insert. The unique index
  // on external_message_id would reject the second, and
  // previously the route returned 500 — which makes Postmark
  // retry indefinitely. Fix: catch unique-violation (Postgres
  // error code 23505) and treat it as the dedup case.
  const insertResult = await admin
    .from("support_messages")
    .insert({
      conversation_id: conversationId,
      author_type: "customer",
      author_id: null,
      body: body.TextBody,
      is_internal_note: false,
      external_message_id: body.MessageID,
      email_metadata: {
        from: body.From,
        from_name: body.FromName ?? null,
        to: body.To,
        subject: body.Subject ?? null,
        date: body.Date ?? null,
        headers: Object.fromEntries(headerMap),
      },
    })
    .select("id")
    .single();
  if (insertResult.error) {
    // Postgres unique violation = the other concurrent retry
    // won. Return success with deduped:true so the provider
    // stops retrying.
    if (insertResult.error.code === "23505") {
      return NextResponse.json(
        { ok: true, deduped: true, reason: "race_resolved" },
        { status: 200 }
      );
    }
    return NextResponse.json(
      { error: "Couldn't insert the customer message." },
      { status: 500 }
    );
  }
  const insertedMsg = insertResult.data;
  if (!insertedMsg) {
    return NextResponse.json(
      { error: "Couldn't insert the customer message." },
      { status: 500 }
    );
  }

  // Queue #2: push the assigned agent that the customer replied.
  // `after()` (not bare void): this runs AFTER the 200 is sent, but Vercel keeps
  // the function alive until it settles — a bare `void` promise would be abandoned
  // when the serverless instance freezes post-response, silently dropping the push.
  if (conversationId) {
    after(() =>
      notifyAssignedAgentOfCustomerMessage({
        conversationId,
        body: body.TextBody,
      })
    );
  }

  // ─── 8. AI first responder — §A16 composition ────────────────
  // Same path the widget uses. Coach + Co-Pilot grade/draft email
  // replies on the same rubric as widget replies. The AI reply
  // is best-effort; we return 200 to the webhook either way so
  // the provider doesn't retry on AI failures.
  // conversationId is guaranteed non-null here — every reachable
  // path above either assigned it or returned early.
  if (!conversationId) {
    return NextResponse.json(
      { error: "Internal: conversation id missing after resolve." },
      { status: 500 }
    );
  }
  // `after()` so the LLM call survives past the 200 — a bare `void` would be
  // frozen with the instance post-response and the AI reply would never generate.
  after(() =>
    runAiFirstResponder({
      conversationId,
      companyId: tenant.company_id,
      customerId,
      customerMessage: customerText,
      customerMessageId: insertedMsg.id,
      headers: body.Headers ?? [],
      from: body.From,
      subject: body.Subject,
    })
  );

  return NextResponse.json(
    { ok: true, conversationId, messageId: insertedMsg.id },
    { status: 200 }
  );
}

/**
 * Extract the local part from an email address. Strips display
 * name wrappers ("Jane <jane@x.com>" → "jane"), strips angle
 * brackets, lowercases. Exported for unit tests — tenant routing
 * depends on this, so a parsing regression silently drops mail.
 */
export function extractLocalPart(to: string): string | null {
  const match = to.match(/<([^>]+)>/);
  const address = (match?.[1] ?? to).trim().toLowerCase();
  const at = address.indexOf("@");
  if (at <= 0) return null;
  return address.slice(0, at);
}

/**
 * Pick the address to route tenant lookup on. Postmark's OriginalRecipient is the ONE
 * address this webhook was delivered to, so it's unambiguous even when the customer put
 * multiple addresses (or reordered them) in the To header. Fall back to the To header
 * when OriginalRecipient is absent/blank — so a provider or test that doesn't send it
 * routes exactly as before (no behavior change; the fix is strictly not-worse).
 *
 * Why this matters: extractLocalPart takes the local part up to the FIRST `@`, so on a
 * multi-recipient To like "cc@customer.com, t-acme@care.elostate.com" it returns "cc" →
 * tenant lookup misses → the support email is silently dropped (tenant_unknown 200-ignore).
 * OriginalRecipient="t-acme@care.elostate.com" routes it correctly.
 */
export function pickInboundRoutingAddress(body: {
  OriginalRecipient?: string;
  To: string;
}): string {
  const orig = body.OriginalRecipient?.trim();
  return orig ? orig : body.To;
}

// Loop breaker window + threshold. A machine auto-responder ping-pong
// fires far faster than a human can round-trip an email, so a small
// count inside a short window is a reliable loop signal with near-zero
// false positives on real threads.
const AI_LOOP_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const AI_LOOP_BREAKER_MAX = 5; // ≥5 AI replies in the window = loop, not a human
// Per-sender flood guard — a spammer opening many DISTINCT threads to one
// tenant address isn't caught by the per-conversation loop breaker (each new
// thread gets its own count). This bounds total AI replies to one sender
// across all their threads inside a wider window.
const AI_SENDER_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const AI_SENDER_MAX = 12; // ≥12 AI replies to one sender in the window = flood

/**
 * AI first responder for email. Best-effort. If anything fails
 * the customer doesn't see an auto-reply, but an agent picks
 * up the conversation from the inbox same as a widget message.
 */
// Exported for the route-integration test that locks the automated-sender suppression wiring
// (the pure detector is tested separately; this pins that the route actually SHORT-CIRCUITS the
// LLM for an automated sender and records the event — a regression that reordered/removed the
// guard would otherwise pass silently, since the rest of the AI-decision path has no route test).
export async function runAiFirstResponder(args: {
  conversationId: string;
  companyId: string;
  customerId: string | null;
  customerMessage: string;
  /** The just-inserted customer message — excluded from history (it goes in as newMessage). */
  customerMessageId: string;
  /** Raw inbound headers + From + Subject — read to suppress AI replies to automated senders (RFC 3834). */
  headers: { Name: string; Value: string }[];
  from: string;
  subject?: string;
}): Promise<void> {
  const admin = createAdminClient();
  try {
    // Respect the human-takeover flag — parity with the widget
    // messages route, which gates the AI reply on
    // conversation.aiResponding (§A21). If an agent claimed this
    // conversation (ai_responding=false), or a prior handoff / loop
    // breaker already flipped it, the AI must stay silent and let the
    // human reply from the inbox (§3.3 — guide, don't overtake). The
    // email route previously skipped this check, so the AI kept
    // auto-replying over an agent who had already taken the thread.
    const { data: conv, error: convErr } = await admin
      .from("support_conversations")
      .select("ai_responding")
      .eq("id", args.conversationId)
      .maybeSingle();
    // Fail closed (no AI reply when the takeover flag can't be read), but logged (review 2026-12-14).
    if (convErr) console.error(`[care inbound email] takeover flag read failed conv=${args.conversationId}; no AI reply: ${convErr.message}`);
    if (!conv || conv.ai_responding === false) return;

    // Honest hand-off detection — if the customer asked for a
    // human, don't AI-reply. The agent inbox surfaces it.
    if (detectHandoffSignal(args.customerMessage)) {
      const { error: flipErr } = await admin
        .from("support_conversations")
        .update({ ai_responding: false })
        .eq("id", args.conversationId);
      // Already inside the route's after(): awaited here. Managers hear of an unassigned handoff (founder 2026-12-10).
      if (!flipErr) await notifyManagersOfHandoff({ conversationId: args.conversationId });
      return;
    }

    // Automated-sender suppression (RFC 3834) — BEFORE spending an LLM call, check whether THIS
    // inbound is itself machine-generated: an out-of-office responder, a bounce/daemon, or bulk/list
    // mail. The count-based loop breaker below BOUNDS a machine ping-pong, but only after ~5 hops
    // (5 LLM calls now, plus 5 unwanted emails once Postmark is live); this stops it at hop 0 with
    // near-zero false positive. Deliberately does NOT flip ai_responding — a single OOO/bounce on a
    // thread must not disable the AI for a human who replies next; each automated inbound is skipped
    // on its own merit (§A16 composes with the loop breaker; §3.4 — don't burn spend on a machine).
    const autoSender = detectAutomatedSender(args.headers, args.from, args.subject);
    if (autoSender.automated) {
      console.warn(
        `[care] email AI suppressed — automated sender (${autoSender.reason}) conv=${args.conversationId}`
      );
      // §3.1 append-only: an agent viewing the thread sees WHY the AI stayed quiet (§3.6), and the
      // reason is greppable for operators tuning the signal set.
      await admin.from("support_conversation_events").insert({
        conversation_id: args.conversationId,
        actor_id: null,
        actor_type: "system",
        event_type: "ai_suppressed_automated",
        metadata: { reason: autoSender.reason },
      }).then((r) => {
        // Review 2026-12-14: an unchecked write vanished silently; best-effort, so log, do not fail.
        if (r.error) console.error(`[care-inbound-email] timeline event not saved: ${r.error.message}`);
      });
      return;
    }

    // Loop breaker — email is machine-to-machine and can ping-pong
    // with the sender's own auto-responder (out-of-office, another
    // bot): our AI reply → their auto-reply → our inbound → our AI
    // reply, each hop costing an LLM call. Count AI replies already
    // sent in this conversation inside a short window; past a small
    // threshold it's a loop, not a human. Flip the AI off so a human
    // takes over and the spend stops (§3.4 — don't pretend to keep
    // answering a machine; §A16 — an email-specific guard the live
    // widget doesn't need).
    const since = new Date(Date.now() - AI_LOOP_WINDOW_MS).toISOString();
    const { count: recentAiReplies, error: loopErr } = await admin
      .from("support_messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", args.conversationId)
      .eq("author_type", "ai")
      .gte("created_at", since);
    // A failed count reads 0 and lets the AI reply, as the sender guard below does (that choice is filed); it is now
    // at least visible (review 2026-12-14).
    if (loopErr) console.error(`[care] email loop breaker count failed conv=${args.conversationId}: ${loopErr.message}`);
    if ((recentAiReplies ?? 0) >= AI_LOOP_BREAKER_MAX) {
      const { error: offErr } = await admin
        .from("support_conversations")
        .update({ ai_responding: false })
        .eq("id", args.conversationId);
      // This turn is suppressed either way; a failed flag means the next email re-counts (review 2026-12-14).
      if (offErr) console.error(`[care] loop breaker flag not saved conv=${args.conversationId}: ${offErr.message}`);
      // Always log — a tripped loop breaker means a customer just stopped
      // getting AI replies; an operator must be able to see WHY in prod, not
      // only in dev (§3.6 make-learning-visible). Fires once per conversation
      // (we just flipped ai_responding off), so it can't spam. A structured
      // §3.1 event is the follow-up; a greppable warn is the floor.
      console.warn(
        `[care] email AI loop breaker tripped conv=${args.conversationId} recentAiReplies=${recentAiReplies}`
      );
      // Durable record in the conversation timeline (§3.1 append-only) so an
      // agent viewing the thread sees WHY the AI went quiet, not just an
      // unexplained silence. actor_type=system (no human silenced it).
      await admin.from("support_conversation_events").insert({
        conversation_id: args.conversationId,
        actor_id: null,
        actor_type: "system",
        event_type: "ai_suppressed_loop",
        metadata: {
          recent_ai_replies: recentAiReplies ?? 0,
          window_ms: AI_LOOP_WINDOW_MS,
        },
      }).then((r) => {
        // Review 2026-12-14: an unchecked write vanished silently; best-effort, so log, do not fail.
        if (r.error) console.error(`[care-inbound-email] timeline event not saved: ${r.error.message}`);
      });
      return;
    }

    // Per-sender flood guard — the loop breaker above is per-conversation, so
    // a spammer opening many DISTINCT threads to one tenant address slips past
    // it (each new thread starts its own count). Bound total AI replies to one
    // sender across ALL their threads in a wider window; past the cap, stop
    // auto-replying to this sender. Their messages still land in the agent
    // inbox — we suppress the AI, not the intake (§A16 composes with the loop
    // breaker; §3.4 — don't burn LLM spend pretending a flood is a customer).
    if (args.customerId) {
      // Paged and counted 100 conversations a request (countSenderAiReplies, 2026-12-10): one request with every
      // thread id failed past ~390 threads and the guard read 0. A failed count (null) still lets the AI reply, as
      // before — the message always reaches the agent inbox; whether a failed count should suppress is filed.
      const senderSince = new Date(Date.now() - AI_SENDER_WINDOW_MS).toISOString();
      const senderAiReplies = await countSenderAiReplies(admin, args.companyId, args.customerId, senderSince, AI_SENDER_MAX);
      if ((senderAiReplies ?? 0) >= AI_SENDER_MAX) {
        // Always log (§3.6) — a flood is a cost/abuse event operators need
        // visible in prod. Unlike the loop breaker this doesn't flip a flag
        // (it's cross-conversation), so it can recur as the window slides;
        // that intermittence IS the signal of an ongoing flood. Sampling is
        // the follow-up if a sustained flood ever makes this noisy.
        console.warn(
          `[care] email AI sender-flood guard tripped customer=${args.customerId} senderAiReplies=${senderAiReplies}`
        );
        // §3.1 record on the current thread. Each suppression is a real
        // event; append-only means the flood leaves an honest trail an
        // agent (and any later analysis) can read.
        await admin.from("support_conversation_events").insert({
          conversation_id: args.conversationId,
          actor_id: null,
          actor_type: "system",
          event_type: "ai_suppressed_flood",
          metadata: {
            sender_ai_replies: senderAiReplies ?? 0,
            window_ms: AI_SENDER_WINDOW_MS,
            customer_id: args.customerId,
          },
        }).then((r) => {
          // Review 2026-12-14: an unchecked write vanished silently; best-effort, so log, do not fail.
          if (r.error) console.error(`[care-inbound-email] timeline event not saved: ${r.error.message}`);
        });
        return;
      }
    }

    const productContext = await getProductContextForTenant(args.companyId);
    // ACMS (0193): current active client-uploaded knowledge, fenced as untrusted
    // DATA inside buildCareSystemPrompt. Same wiring as the widget messages route.
    // A knowledge read error degrades the customer reply to product-context-only (logged), rather
    // than failing a customer turn whose message is already saved.
    const referenceKnowledge = await getActiveKnowledgeForCompany(args.companyId).catch((e: unknown) => {
      // eslint-disable-next-line no-console
      console.error("[care] knowledge read failed; replying without it", e instanceof Error ? e.message : e);
      return null;
    });
    // Per the 2026-06-24 audit (H2): email-channel customers were
    // always getting "Jeff" because this caller didn't pass the
    // per-tenant agent name. Load the tenant config and thread the
    // name through, same as the messages route. Falls back to 'Jeff'
    // inside buildCareSystemPrompt if config is null.
    const tenant = await getCareTenantConfigByCompanyId(args.companyId);
    const systemPrompt = buildCareSystemPrompt({
      productContext,
      // The business's own customer-assistance guidance (0202) — same wiring as the widget route.
      assistanceGuidance: tenant?.aiAssistanceGuidance ?? undefined,
      referenceKnowledge: referenceKnowledge ?? undefined,
      agentName: tenant?.aiName,
      // F2 (founder 2026-07-22): honour the per-tenant voice settings (previously loaded but unused).
      aiTone: tenant?.aiTone,
      aiResponseLength: tenant?.aiResponseLength,
    });
    // Pull the visible thread so the email AI sees the conversation context — its own prior
    // replies AND the customer's earlier emails — via the SAME shared helper the widget messages
    // route uses (buildRecentTurns). Previously this was `recentTurns: []`, so on a multi-email
    // thread the AI replied context-blind (re-introduced itself every time). The just-inserted
    // customer message is excluded (it goes in as newMessage).
    // Best-effort context: listCareMessagesForCustomer now THROWS on a fetch failure (so the widget
    // route can 500 instead of flashing empty). Here that would be wrong — a transient error must not
    // fail the email reply; degrade to context-blind (the pre-context-feature behavior) instead.
    let priorMessages: Awaited<ReturnType<typeof listCareMessagesForCustomer>> = [];
    try {
      priorMessages = await listCareMessagesForCustomer(args.conversationId);
    } catch {
      /* transient read failure — reply without prior-thread context rather than fail the email */
    }
    const recentTurns = buildRecentTurns(priorMessages, args.customerMessageId);

    const userMessage = buildCareUserMessage({
      newMessage: args.customerMessage,
      context: {
        productContext,
        recentTurns,
      },
    });

    const reply = await generateCareReply({
      systemPrompt,
      userMessage,
      // Charged to the tenant's company on its AI usage meter; not gated (Care).
      meterCompanyId: args.companyId ?? null,
    });

    // Mirror the widget's AI-reply handoff handling (audit 2026-07-23 — §1.2 class-check of the widget
    // blank-bubble/leak fix). Before this, the email path inserted reply.text RAW: (1) the [[HANDOFF]]
    // sentinel LEAKED into the customer's email, and (2) when the AI itself handed off it did NOT flip
    // ai_responding, so the AI kept auto-replying to the next email instead of ceding to a human (§3.3).
    const aiHandsOff = detectHandoffSignal(reply.text);
    // A link the AI wasn't given never reaches the customer (text/links.ts), as on the widget.
    const linked = withoutUngivenLinks(stripHandoffSentinel(reply.text), businessGivenText(systemPrompt, recentTurns));
    if (linked.removed.length) console.warn(`[care.email] removed ${linked.removed.length} link(s) the AI wasn't given`);
    const body = linked.text;

    // On a handoff where the AI emitted ONLY the sentinel (empty after strip), the customer would
    // otherwise get silence on email — the widget posts HANDOFF_NOTICE regardless, so email must too.
    // Fall back to the notice so a handoff ALWAYS tells the customer a human is coming (§3.3 req #1).
    // A non-empty reply already says it warmly, so we don't ALSO send the notice — that would
    // double-email the customer. Empty + no-handoff → send nothing (nothing to say; not a handoff).
    const outboundBody = resolveEmailReplyBody(body, aiHandsOff, HANDOFF_NOTICE);

    let insertedAiId: string | null = null;
    if (outboundBody) {
      const { data: aiMsg, error: aiMsgErr } = await admin
        .from("support_messages")
        .insert({
          conversation_id: args.conversationId,
          author_type: "ai",
          author_id: null,
          body: outboundBody,
          is_internal_note: false,
        })
        .select("id")
        .single();
      insertedAiId = aiMsg?.id ?? null;
      // A reply that could not be stored is not sent (the send needs its id); say so (review 2026-12-14), else the
      // customer simply never hears back and nothing shows why.
      if (!insertedAiId) console.error(`[care-inbound-email] AI reply not stored, not sent conv=${args.conversationId}: ${aiMsgErr?.message ?? "no row"}`);
    }

    // §3.3 — when the AI says it's bringing in a human, it must actually cede the thread so the next
    // inbound email routes to the agent inbox, not another AI reply. (Same flip the pre-check uses.)
    if (aiHandsOff) {
      const { error: flipErr } = await admin
        .from("support_conversations")
        .update({ ai_responding: false })
        .eq("id", args.conversationId);
      if (!flipErr) await notifyManagersOfHandoff({ conversationId: args.conversationId });
    }

    // DELIVER the AI reply to the customer's inbox. On the EMAIL channel, STORING the message is not
    // delivery (unlike the widget, which the customer polls) — without this dispatch the customer who
    // emailed in never receives the AI first-responder's reply (they get silence). Mirrors the agent
    // messages route's outbound dispatch (A28). SAFE: dispatchOutboundEmailReply returns {ok:false}
    // (logged, sends nothing) when POSTMARK_SERVER_TOKEN / CARE_EMAIL_HOST_DOMAIN are unset, so it
    // only sends real email once outbound is actually configured — the same gate the agent route uses.
    if (insertedAiId) {
      const dispatch = await dispatchOutboundEmailReply({
        conversationId: args.conversationId,
        messageId: insertedAiId,
      });
      if (!dispatch.ok) {
        if (dispatch.unconfigured) {
          // Benign: outbound email isn't set up in this environment (dev/demo,
          // or a tenant not yet on email). Expected — the reply is stored and
          // the widget/inbox still show it. Log at warn (not error) so it
          // doesn't drown a REAL failure in the logs.
          // eslint-disable-next-line no-console
          console.warn(
            `[care] email outbound skipped (not configured) conv=${args.conversationId}: ${dispatch.error}`
          );
        } else {
          // GENUINE failure: outbound IS configured but the send didn't land
          // (Postmark error / bad recipient / data problem). On the EMAIL
          // channel storing != delivering, so the customer who emailed in got
          // SILENCE and no agent knows. This is a real incident — log at error.
          // eslint-disable-next-line no-console
          console.error(
            `[care] email AI reply outbound dispatch FAILED (configured) conv=${args.conversationId} msg=${insertedAiId}: ${dispatch.error}`
          );
          // FOUNDER-GATED (closure finding 12, remaining half): the honest
          // remediation — cede the thread to a human (flip ai_responding=false)
          // and surface the undelivered reply in the agent inbox — is a product
          // decision (cede immediately vs. retry first; how to signal
          // "undelivered" in the UI). Not built unilaterally per surface-don't-
          // overtake; the distinguished error log above at least makes the
          // incident VISIBLE now instead of hiding it in dev noise.
        }
      }
    }
  } catch (e) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[care] email AI first responder failed", e);
    }
    if (e instanceof LlmError) {
      // No-op — agent inbox surfaces the conversation, no AI reply
      // was sent.
    }
  }
}
