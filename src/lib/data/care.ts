import "server-only";
import { after } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { createAdminClient as createServiceRoleClient } from "@/lib/supabase/admin";
import { careQualityScore } from "@/lib/care/careQualityGrade";
import { strictMutate } from "@/lib/supabase/strictUpdate";
import { fetchAllPaged, fetchAllPagedIn, fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { notifyAssignedAgentOfCustomerMessage, notifyManagersOfHandoff } from "@/lib/notifications/careNotify";
import { sanitizeOrIlikeTerm } from "@/lib/data/searchTerm";
import {
  isMissingColumnError,
  isMissingRelationError,
  type PostgrestLikeError,
} from "@/lib/coach/v5/migrationGuard";
import { HANDOFF_NOTICE } from "@/lib/care/handoverNotice";
import { deriveCareAccess } from "@/lib/api/careAgentAuth";
import {
  aggregateCustomerPatterns,
  type CustomerPatterns,
} from "@/lib/care/customerPatterns";

/**
 * ELOSTATE Care — data layer.
 *
 * Two access patterns coexist:
 *  - Customer-side (no auth) → uses service-role on the server,
 *    scopes by session_token. The widget never touches the DB
 *    directly; everything routes through API handlers in
 *    src/app/api/care/*.
 *  - Agent-side (authenticated) → uses the standard server
 *    client; RLS policies from 0034 enforce company-scoping.
 *
 * Keep these functions small and focused. The route handlers do
 * the AI-call orchestration; this file is pure data access.
 */

export type SupportConversation = {
  id: string;
  companyId: string;
  customerId: string | null;
  sessionToken: string;
  status:
    | "open"
    | "in_conversation"
    | "awaiting_customer"
    | "resolved"
    | "closed";
  assignedAgentId: string | null;
  source: "web_widget" | "email" | "embedded_widget";
  aiResponding: boolean;
  subject: string | null;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  lastMessageAuthorType: string | null; // 0087 — author of the most recent message
  firstResponseAt: string | null;
  resolvedAt: string | null;
  // §0 Understanding Gate moment for support (0036). Null until
  // the agent has reviewed the Read Phase panel.
  readingCompleteAt: string | null;
  // §1.1 captured outcome category (0036) for pattern detection.
  resolutionOutcomeCategory: string | null;
  // Supervisor guidance flag (0044). Non-null when an agent has
  // requested supervisor input on this conversation. Orthogonal
  // to status — a conversation in any status can carry a flag.
  supervisorGuidanceRequestedAt: string | null;
  // Handover capture (0188). The customer's concern, captured on the handoff card
  // when Jeff brings in a human. All null until captured (capture is optional).
  // handoffTopic = machine value from handoverTopics.ts; handoffTopicDetail = the
  // customer's own words when they chose "Other"; orderNumber = e-commerce reference.
  handoffTopic: string | null;
  handoffTopicDetail: string | null;
  orderNumber: string | null;
  createdAt: string;
};

/**
 * Coach v6 count-based output. Per A11 the System counts facts;
 * the agent/leader render the verdict. Shape mirrors
 * src/lib/care/grader.ts CoachCounts; kept local to the data
 * layer to avoid cross-importing server-only code.
 */
export type CoachCountsValue = {
  positive: {
    acknowledged: 0 | 1;
    answered: 0 | 1;
    next_step: 0 | 1;
  };
  risks: {
    unsupported_absolutes: number;
    fabricated_specifics: number;
    empty_filler: number;
  };
  reason_internal: string;
};

export type SupportMessage = {
  id: string;
  conversationId: string;
  authorType: "customer" | "ai" | "agent" | "system";
  authorId: string | null;
  body: string;
  isInternalNote: boolean;
  createdAt: string;
  /** v5 enum, kept for back-compat. New UI reads coachCounts. */
  coachGrade: "productive" | "neutral" | "needs_guidance" | "withheld" | null;
  coachReasonInternal: string | null;
  coachGradedAt: string | null;
  /** Coach v6 count-based rubric. Null when the grader withheld
   *  or the message was graded before migration 0040. */
  coachCounts: CoachCountsValue | null;
  /** A16 direction 2 — Co-Pilot reasoning persisted on the
   *  message when the agent invoked Co-Pilot to draft it. The
   *  grader reads this when scoring to honor deliberate shape
   *  choices. NULL when the agent typed without Co-Pilot. */
  coPilotReasoning: string | null;
  /** Analytics flag — did the agent invoke Co-Pilot during
   *  drafting? Independent of coPilotReasoning (which can be
   *  null even if invoked, if the LLM call failed). */
  coPilotInvoked: boolean;
  /** 0058 — message kind. Default 'message'; 'attachment' for
   *  file uploads (media_url carries the file pointer). */
  kind: "message" | "attachment" | "system";
  mediaUrl: string | null;
  mediaType: string | null;
};

function mapConversation(row: Record<string, unknown>): SupportConversation {
  return {
    id: row.id as string,
    companyId: row.company_id as string,
    customerId: (row.customer_id as string | null) ?? null,
    sessionToken: row.session_token as string,
    status: row.status as SupportConversation["status"],
    assignedAgentId: (row.assigned_agent_id as string | null) ?? null,
    source: row.source as SupportConversation["source"],
    aiResponding: row.ai_responding as boolean,
    subject: (row.subject as string | null) ?? null,
    firstMessageAt: (row.first_message_at as string | null) ?? null,
    lastMessageAt: (row.last_message_at as string | null) ?? null,
    // 0087 — who authored the most recent message (drives the inbox-wide new-
    // customer-message chime). Null on rows that predate 0087 until re-stamped.
    lastMessageAuthorType:
      (row.last_message_author_type as string | null) ?? null,
    firstResponseAt: (row.first_response_at as string | null) ?? null,
    resolvedAt: (row.resolved_at as string | null) ?? null,
    readingCompleteAt: (row.reading_complete_at as string | null) ?? null,
    resolutionOutcomeCategory:
      (row.resolution_outcome_category as string | null) ?? null,
    supervisorGuidanceRequestedAt:
      (row.supervisor_guidance_requested_at as string | null) ?? null,
    // Handover capture (0188). Absent (→ null) on select("*") until the migration
    // is applied, so the whole surface degrades gracefully to "not captured".
    handoffTopic: (row.handoff_topic as string | null) ?? null,
    handoffTopicDetail: (row.handoff_topic_detail as string | null) ?? null,
    orderNumber: (row.order_number as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

function mapMessage(row: Record<string, unknown>): SupportMessage {
  return {
    id: row.id as string,
    conversationId: row.conversation_id as string,
    authorType: row.author_type as SupportMessage["authorType"],
    authorId: (row.author_id as string | null) ?? null,
    body: row.body as string,
    isInternalNote: row.is_internal_note as boolean,
    createdAt: row.created_at as string,
    coachGrade: (row.coach_grade as SupportMessage["coachGrade"]) ?? null,
    coachReasonInternal:
      (row.coach_reason_internal as string | null) ?? null,
    coachGradedAt: (row.coach_graded_at as string | null) ?? null,
    coachCounts: (row.coach_counts as CoachCountsValue | null) ?? null,
    coPilotReasoning: (row.co_pilot_reasoning as string | null) ?? null,
    coPilotInvoked: (row.co_pilot_invoked as boolean | null) ?? false,
    kind: (row.kind as SupportMessage["kind"]) ?? "message",
    mediaUrl: (row.media_url as string | null) ?? null,
    mediaType: (row.media_type as string | null) ?? null,
  };
}

/**
 * Format a conversation's VISIBLE messages (internal notes excluded) as a plain
 * "Role: body" transcript for an LLM prompt. Shared by the Dissect diagnosis and its
 * Ask-Coach follow-up so both ground the model in the IDENTICALLY-shaped thread (A14/A16 —
 * one data contract; a drifted re-format would let the diagnosis and the discussion run on
 * different shapes of the same conversation).
 */
export function formatVisibleThreadForPrompt(messages: SupportMessage[]): string {
  return messages
    .filter((m) => !m.isInternalNote)
    .map((m) => {
      const role =
        m.authorType === "customer"
          ? "Customer"
          : m.authorType === "agent"
            ? "Agent"
            : m.authorType === "ai"
              ? "AI"
              : "System";
      return `${role}: ${m.body}`;
    })
    .join("\n");
}

// ─── Customer-side (service-role; no auth) ────────────────────

/**
 * Count conversations a tenant has created in the current calendar
 * month (UTC). Used for monthly quota enforcement on white-label
 * tenants. Calendar-month boundary (not rolling 30d) is the honest
 * shape for "you bought N conversations / month" — the bucket
 * resets at midnight UTC on the 1st.
 */
export async function countCareConversationsThisMonth(
  companyId: string
): Promise<number> {
  const sb = createServiceRoleClient();
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  ).toISOString();
  const { count, error } = await sb
    .from("support_conversations")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .gte("created_at", monthStart);
  // A failed count is not 0: reading it as 0 skipped the monthly quota while the count was failing (review 2026-12-14).
  if (error) throw new Error(`Failed to count this month's conversations: ${error.message}`);
  return count ?? 0;
}

/**
 * Create a new customer support conversation for a given tenant.
 * Returns the new row including the session_token the widget
 * persists for subsequent requests.
 */
/** How long a widget's start id finds the conversation it made: long enough for a retry after a lost answer (0592). */
const START_REPLAY_MS = 10 * 60_000;

/**
 * The conversation a widget's start attempt already made, or null (0592). Only within ten minutes of its start: the id
 * answers a retry after a lost answer, not a later visit. "failed" when the read itself failed, so the caller never
 * makes a second conversation on a lookup it could not do.
 */
export async function findCareConversationByStartRequest(
  companyId: string,
  startRequestId: string
): Promise<SupportConversation | null | "failed"> {
  const sb = createServiceRoleClient();
  const { data, error } = await sb
    .from("support_conversations")
    .select("*")
    .eq("company_id", companyId)
    .eq("start_request_id", startRequestId)
    .gte("created_at", new Date(Date.now() - START_REPLAY_MS).toISOString())
    .maybeSingle();
  // Before 0592 is applied there is no column and no earlier attempt to find: the start goes ahead as before.
  if (error && isMissingColumnError(error, "start_request_id")) return null;
  if (error) {
    // eslint-disable-next-line no-console
    console.error(`[care.findConversationByStartRequest] read failed companyId=${companyId} error=${error.message}`);
    return "failed";
  }
  return data ? mapConversation(data) : null;
}

export async function createCareConversation(args: {
  companyId: string;
  source?: "web_widget" | "embedded_widget";
  subject?: string;
  /** The widget's id for this start attempt (0592): a second insert with it finds the first conversation. */
  startRequestId?: string;
}): Promise<(SupportConversation & { replayed?: true }) | null> {
  const sb = createServiceRoleClient();
  const insert = (withId: boolean) =>
    sb
      .from("support_conversations")
      .insert({
        company_id: args.companyId,
        source: args.source ?? "web_widget",
        subject: args.subject ?? null,
        ...(withId && args.startRequestId ? { start_request_id: args.startRequestId } : {}),
      })
      .select("*")
      .single();
  let { data, error } = await insert(true);
  // Before 0592 is applied the column is missing: the conversation is made without the id, as before.
  if (error && args.startRequestId && isMissingColumnError(error, "start_request_id")) ({ data, error } = await insert(false));
  if (error?.code === "23505" && args.startRequestId) {
    // Two attempts with the same id at once: the other one made it, so this one answers with that conversation.
    const made = await findCareConversationByStartRequest(args.companyId, args.startRequestId);
    if (made && made !== "failed") return { ...made, replayed: true };
    // The id belongs to a conversation older than the window: this is a new start, so it is made without the id,
    // rather than answering "try again" to every press after (supervisor round 38).
    if (made === null) ({ data, error } = await insert(false));
  }
  if (error || !data) {
    // Log in ALL environments — the dev-only warn was hiding
    // production failures (RLS, schema drift, missing FK) at
    // the exact moment we needed to see them. The widget gives
    // the user 'Couldn't send'; this line tells the operator
    // why.
    // eslint-disable-next-line no-console
    console.error(
      `[care.createConversation] insert failed companyId=${args.companyId} source=${args.source ?? "web_widget"} error=${error?.message ?? "no row returned"}`
    );
    return null;
  }
  return mapConversation(data);
}

/**
 * Look up a conversation by its session_token. Customer-side
 * route handlers call this on every request to validate the
 * widget's bearer before doing any work.
 */
export async function getCareConversationByToken(
  token: string
): Promise<SupportConversation | null> {
  if (!token) return null;
  const sb = createServiceRoleClient();
  const { data, error } = await sb
    .from("support_conversations")
    .select("*")
    .eq("session_token", token)
    .maybeSingle();
  // Classify: `null` means the token genuinely matches no conversation (the routes 404). A transient query
  // error must NOT collapse to null → a false 404 ("Conversation not found") that makes the customer's
  // conversation look deleted (error-as-no-data, INV22 / §3.4). Throw so the routes surface a 500 and the
  // widget keeps its state. Fail-closed: a throw denies the request, it never grants access.
  if (error) throw new Error(`Failed to load the conversation: ${error.message}`);
  return data ? mapConversation(data) : null;
}

/**
 * Get the message thread for a conversation, ordered oldest first.
 * Filters out internal notes (those are agent-only — the widget
 * never sees them).
 */
export async function listCareMessagesForCustomer(
  conversationId: string
): Promise<SupportMessage[]> {
  const sb = createServiceRoleClient();
  // PAGED (fetchAllPaged): a raw .select() is silently capped at 1000 rows by PostgREST, and with the ascending
  // order that dropped the NEWEST messages of a >1000-message thread — the customer + the AI copilot/dissect
  // reading the thread would see stale, truncated history (audit 2026-08-14). Paging past the cap preserves the
  // full-thread behavior. The secondary `.order("id")` keeps range paging deterministic across a created_at tie
  // at a page boundary. fetchAllPaged THROWS on a read error (its contract) — surfacing the failure rather than
  // swallowing it as an empty thread (INV22 / §3.4): the widget's messages route turns the throw into a 500 so
  // the customer's chat keeps its prior messages instead of flashing empty on a transient poll error.
  const data = await fetchAllPaged<Record<string, unknown>>(
    (from, to) =>
      sb
        .from("support_messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .eq("is_internal_note", false)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    { label: "care conversation messages" }
  );
  return data.map(mapMessage);
}

/**
 * Append a message authored by the customer. The trigger from
 * 0034 stamps first/last_message_at on the conversation row.
 */
export async function postCustomerMessage(args: {
  conversationId: string;
  body: string;
  medium?: "text" | "voice";
  /** 0058 — customer-uploaded files post an attachment-kind
   *  message; media_url carries the file pointer. */
  kind?: "message" | "attachment";
  mediaUrl?: string | null;
  mediaType?: string | null;
}): Promise<SupportMessage | null> {
  const sb = createServiceRoleClient();
  const { data, error } = await sb
    .from("support_messages")
    .insert({
      conversation_id: args.conversationId,
      author_type: "customer",
      body: args.body,
      medium: args.medium ?? "text",
      kind: args.kind ?? "message",
      media_url: args.mediaUrl ?? null,
      media_type: args.mediaType ?? null,
    })
    .select("*")
    .single();
  if (error || !data) {
    // eslint-disable-next-line no-console
    console.error(
      `[care.postCustomerMessage] insert failed conversationId=${args.conversationId} error=${error?.message ?? "no row returned"}`
    );
    return null;
  }
  // Queue #2: push the assigned agent that a customer replied. Use `after()`,
  // NOT a bare `void` — postCustomerMessage runs inside a route handler that
  // returns its response as soon as the message write lands, and the push is a
  // Web-Push HTTP round-trip that's typically still in flight at that point. A
  // bare `void` promise is abandoned when the serverless instance freezes
  // post-response, silently dropping the "customer replied" push — worst in the
  // agent-claimed (non-AI) branch, the exact case a human agent needs it. This
  // matches the inbound-email path, which already wraps the SAME notify in
  // after() for this reason. after() keeps the instance alive until it settles.
  after(() =>
    notifyAssignedAgentOfCustomerMessage({
      conversationId: args.conversationId,
      body: args.body,
    })
  );
  return mapMessage(data);
}

/**
 * Append an AI-authored reply. Called by the route handler after
 * generateCareReply returns.
 */
export async function postAiMessage(args: {
  conversationId: string;
  body: string;
}): Promise<SupportMessage | null> {
  const sb = createServiceRoleClient();
  const { data, error } = await sb
    .from("support_messages")
    .insert({
      conversation_id: args.conversationId,
      author_type: "ai",
      body: args.body,
    })
    .select("*")
    .single();
  if (error || !data) return null;
  return mapMessage(data);
}

/**
 * Append a system-authored notice — a neutral, centered line the widget renders
 * distinctly from customer/AI/agent turns (author_type + kind = 'system'). Used by the
 * handover flow (0188) to tell the customer "connecting you with a support agent" when
 * Jeff escalates OR when an agent claims the conversation. NOT graded, NOT an AI turn:
 * it must never re-trigger the AI reply path, so it carries its own author_type.
 */
export async function postSystemMessage(args: {
  conversationId: string;
  body: string;
}): Promise<SupportMessage | null> {
  const sb = createServiceRoleClient();
  const { data, error } = await sb
    .from("support_messages")
    .insert({
      conversation_id: args.conversationId,
      author_type: "system",
      kind: "system",
      body: args.body,
    })
    .select("*")
    .single();
  if (error || !data) {
    // eslint-disable-next-line no-console
    console.error(
      `[care.postSystemMessage] insert failed conversationId=${args.conversationId} error=${error?.message ?? "no row returned"}`
    );
    return null;
  }
  return mapMessage(data);
}

/**
 * Handover capture (0188). When the customer fills the handoff card, persist:
 *  - full name + email → support_customers (upserted by email when present, so a
 *    returning customer with the same email is deduped; linked via customer_id).
 *  - concern topic + free-text detail + order number → the conversation row.
 *
 * Every field is optional (founder: never block the customer). Runs on the customer
 * side (service-role, no auth) and MUST NOT touch ai_responding — capturing details is
 * not a message and must never wake the AI. Degrades gracefully if 0188 is not yet
 * applied: the conversation-field write is retried without the new columns so the
 * customer link (customer_id) still lands and nothing 500s (migration-coupling lesson).
 */
export async function captureHandoffDetails(args: {
  conversationId: string;
  companyId: string;
  name?: string | null;
  email?: string | null;
  topic?: string | null;
  topicDetail?: string | null;
  orderNumber?: string | null;
}): Promise<{ ok: boolean; customerId: string | null; concernDeferred?: boolean }> {
  const sb = createServiceRoleClient();
  const name = args.name?.trim() || null;
  const email = args.email?.trim().toLowerCase() || null;

  // 1. Upsert / link the customer when we have something to identify them by.
  let customerId: string | null = null;
  if (email) {
    // Dedupe on (company_id, email) — the unique constraint from 0034. The email here is typed by an anonymous
    // visitor and never verified (outside C.A.R.E review 2026-12-14), so an EXISTING customer's record is linked but
    // never rewritten: a stranger typing a real customer's email can't rename them. A new email makes a new record with
    // the name given. (The agent's panel says a widget email is unverified.)
    const { data: existing, error: exErr } = await sb
      .from("support_customers")
      .select("id")
      .eq("company_id", args.companyId)
      .eq("email", email)
      .maybeSingle();
    const { data: up, error: upErr } = exErr
      ? { data: null, error: exErr }
      : existing
        ? { data: existing, error: null }
        : await sb
            .from("support_customers")
            .upsert({ company_id: args.companyId, email, ...(name ? { name } : {}) }, { onConflict: "company_id,email", ignoreDuplicates: true })
            .select("id")
            .maybeSingle();
    // §3.4 observability (audit finding F2): a swallowed failure here silently loses the
    // customer's identity while the endpoint still returns ok. Log it like every other
    // write in this file, so a real RLS/constraint failure is visible, not invisible.
    if (upErr) {
      // eslint-disable-next-line no-console
      console.error(
        `[care.captureHandoffDetails] customer upsert failed companyId=${args.companyId} error=${upErr.message}`
      );
    }
    customerId = (up?.id as string | undefined) ?? null;
    // Two submissions with the same new email at once: the losing upsert is ignored as a duplicate and returns no row,
    // with no error. Read the row the winner made rather than drop the link (review 2026-12-21).
    if (!customerId && !upErr) {
      const { data: again } = await sb
        .from("support_customers")
        .select("id")
        .eq("company_id", args.companyId)
        .eq("email", email)
        .maybeSingle();
      customerId = (again?.id as string | undefined) ?? null;
    }
  } else if (name) {
    // No email to dedupe on — record the name so the agent still sees who they're
    // talking to. One row per capture is acceptable (name-only can't be deduped).
    const { data: ins, error: insErr } = await sb
      .from("support_customers")
      .insert({ company_id: args.companyId, name })
      .select("id")
      .maybeSingle();
    if (insErr) {
      // eslint-disable-next-line no-console
      console.error(
        `[care.captureHandoffDetails] customer insert failed companyId=${args.companyId} error=${insErr.message}`
      );
    }
    customerId = (ins?.id as string | undefined) ?? null;
  }

  // A name or email was given and no customer record came of it: the agent would never see who this is, so the
  // capture is not ok, whatever else lands below (review 2026-12-21 — it answered ok and the widget cleared the
  // card). Retrying is safe: the email lookup dedupes and the conversation fields are rewritten with the same values.
  const identityLost = Boolean(email || name) && !customerId;

  // 2. Write the conversation-level fields (+ link the customer). NEVER ai_responding.
  const full: Record<string, unknown> = {};
  if (customerId) full.customer_id = customerId;
  if (args.topic) full.handoff_topic = args.topic;
  if (args.topicDetail?.trim()) full.handoff_topic_detail = args.topicDetail.trim();
  if (args.orderNumber?.trim()) full.order_number = args.orderNumber.trim();
  if (Object.keys(full).length === 0) return { ok: !identityLost, customerId };

  const hadConcern = Boolean(
    full.handoff_topic || full.handoff_topic_detail || full.order_number
  );

  const { error } = await sb
    .from("support_conversations")
    .update(full)
    .eq("id", args.conversationId);

  if (error) {
    // Pre-0188 fallback: the new columns don't exist yet. Still land the customer link
    // (an existing column) so the agent at least gets name/email; drop the topic/order
    // fields until the migration is applied. Any OTHER error stays loud.
    const newColMissing =
      isMissingColumnError(error, "handoff_topic") ||
      isMissingColumnError(error, "handoff_topic_detail") ||
      isMissingColumnError(error, "order_number");
    if (!newColMissing) {
      // eslint-disable-next-line no-console
      console.error(
        `[care.captureHandoffDetails] update failed conversationId=${args.conversationId} error=${error.message}`
      );
      return { ok: false, customerId };
    }
    if (customerId) {
      const { error: linkErr } = await sb
        .from("support_conversations")
        .update({ customer_id: customerId })
        .eq("id", args.conversationId);
      if (linkErr) {
        // eslint-disable-next-line no-console
        console.error(
          `[care.captureHandoffDetails] ALERT customer link failed conversationId=${args.conversationId} error=${linkErr.message}`
        );
        return { ok: false, customerId };
      }
    }
    // Audit finding F1 (A34 #2 / §3.4): pre-0188 the concern/order columns don't exist, so
    // those fields were silently DROPPED while name/email were kept. A34 says a write that
    // can't persist must not degrade silently. We can't persist here (no column), but we can
    // be HONEST about it: log the drop (naming what was lost) and signal it up so the route/
    // widget can tell the customer "we'll follow up" instead of implying their concern was
    // captured. The founder-facing card-gating option (hide topic/order until schema-ready)
    // remains a separate decision; this is the minimal honesty fix.
    if (hadConcern) {
      // eslint-disable-next-line no-console
      console.error(
        `[care.captureHandoffDetails] concern/order DROPPED (0188 unapplied) conversationId=${args.conversationId} — apply migration 0188`
      );
      return { ok: !identityLost, customerId, concernDeferred: true };
    }
  }
  return { ok: !identityLost, customerId };
}

/**
 * Flip ai_responding=false when the AI hands off. The next
 * customer message no longer triggers an AI reply; the inbox is
 * the agent's to handle.
 */
export async function markConversationHandedOff(
  conversationId: string
): Promise<void> {
  const sb = createServiceRoleClient();
  const { error } = await sb
    .from("support_conversations")
    .update({ ai_responding: false })
    .eq("id", conversationId);
  // Observability (audit 2026-07-09): a silent failure here is a BROKEN PROMISE
  // to the customer — both call sites have already told them "I'm bringing in a
  // teammate", but if this flip doesn't land, ai_responding stays true and the
  // next customer message gets ANOTHER AI reply instead of the human. Log it in
  // all environments so the operator sees a stuck handoff, matching the
  // create-conversation / post-message pattern in this file. (Kept void: both
  // callers are post-message fire-and-forget; escalate to retry only if the log
  // shows real failures — §1.5 organic.)
  if (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[care.markConversationHandedOff] flip failed conversationId=${conversationId} error=${error.message} — AI may keep replying after a handoff was promised`
    );
    return;
  }
  // The customer was just told a teammate is coming: tell the managers when no agent is assigned
  // (founder 2026-12-10). after() keeps the instance alive past the response, as for the reply push.
  after(() => notifyManagersOfHandoff({ conversationId }));
}

// ─── Agent-side (authenticated; RLS-scoped) ──────────────────

/**
 * Lightweight C.A.R.E counts for the Command Center surface.
 *
 * Per TT.md A21 (2026-06-18) — Command Center is the operational
 * hub, but until this fix it surfaced tasks/signals/problems/
 * resolutions WITHOUT any support state. A tenant running
 * C.A.R.E would land on Command Center and not see open
 * customer conversations, supervisor-guidance-needed cases,
 * or unread incoming messages. L3 composition gap: the user's
 * "daily standup" view was incomplete.
 *
 * Returns:
 *   - hasActivity: true if the tenant has ANY support
 *     conversation ever (gates whether to show the section)
 *   - openCount: not resolved/closed — i.e. status in
 *     (open, in_conversation, awaiting_customer)
 *   - needsGuidanceCount: supervisor_guidance_requested_at
 *     IS NOT NULL AND status != 'closed'
 *   - awaitingFirstReplyCount: status='open' (AI is first
 *     responder, no human agent has claimed it yet — the most
 *     time-sensitive subset)
 *
 * Uses head:true count queries — cheap. Returns null on any
 * error so the page can omit the section instead of showing
 * misleading zeros.
 */
/**
 * Conversation statuses that count as OPEN (not resolved/closed) — the single
 * source for "open conversation". These are the REAL statuses from the 0034 enum
 * (open / in_conversation / awaiting_customer / resolved / closed) and match the
 * 0035 view. This exists because openCount previously filtered on
 * ["new","open","assigned","waiting"] — three of which are NOT valid statuses, so
 * the count silently collapsed to just 'open' (dropping every agent-engaged
 * conversation). Semantics: 'open' = AI first responder, no agent yet;
 * 'in_conversation' = agent actively replying; 'awaiting_customer' = agent
 * replied, waiting on the customer.
 */
export const OPEN_CONVERSATION_STATUSES = [
  "open",
  "in_conversation",
  "awaiting_customer",
];

/** The AI-first-responder state — a conversation no human agent has claimed yet;
 *  this is what "awaiting first (agent) reply" means (was mis-filtered as the
 *  non-existent 'new', so the count was permanently 0). */
export const AWAITING_FIRST_REPLY_STATUS = "open";

export type CareCommandStats = {
  hasActivity: boolean;
  openCount: number;
  needsGuidanceCount: number;
  awaitingFirstReplyCount: number;
  /** Per TT.md A21 audit (2026-06-18) MED finding — until this,
   *  due durability checks (scheduled 7 days after resolution
   *  per §3.5) had an endpoint (listDueDurabilityChecks) but
   *  NO UI surface. The constitutional loop fired but humans
   *  never saw the prompt to render the verdict. Surfacing
   *  here puts it on the operational hub. */
  dueDurabilityCount: number;
};

export async function fetchCareCommandStats(): Promise<CareCommandStats | null> {
  try {
    const sb = await createServerClient();

    const totalProbe = await sb
      .from("support_conversations")
      .select("id", { count: "exact", head: true });
    if (totalProbe.error) return null;
    const hasActivity = (totalProbe.count ?? 0) > 0;
    if (!hasActivity) {
      return {
        hasActivity: false,
        openCount: 0,
        needsGuidanceCount: 0,
        awaitingFirstReplyCount: 0,
        dueDurabilityCount: 0,
      };
    }

    // The four stat probes are mutually independent count/head reads (none consumes
    // another's result), so they run concurrently instead of four serial round-trips on
    // this dashboard-load path. The totalProbe gate above stays sequential — it
    // short-circuits the whole no-activity case before we bother with these.
    // (durabilityProbe: §3.5 durability checks scheduled 7+ days ago not yet reviewed.)
    const [openProbe, guidanceProbe, newProbe, durabilityProbe] = await Promise.all([
      sb
        .from("support_conversations")
        .select("id", { count: "exact", head: true })
        .in("status", OPEN_CONVERSATION_STATUSES),
      sb
        .from("support_conversations")
        .select("id", { count: "exact", head: true })
        .not("supervisor_guidance_requested_at", "is", null)
        .neq("status", "closed"),
      sb
        .from("support_conversations")
        .select("id", { count: "exact", head: true })
        .eq("status", AWAITING_FIRST_REPLY_STATUS),
      sb
        .from("support_durability_checks")
        .select("id", { count: "exact", head: true })
        .is("checked_at", null)
        .lte("scheduled_for", new Date().toISOString()),
    ]);

    // A failed probe is not a zero (2026-12-15): "0 need guidance" on the hub would tell a supervisor nothing is waiting
    // on them. Any failure answers null, the same as a failed total, and the section is left out instead.
    const failed = openProbe.error ?? guidanceProbe.error ?? newProbe.error ?? durabilityProbe.error;
    if (failed) {
      console.error(`[care] command stats probe failed: ${failed.message}`);
      return null;
    }
    return {
      hasActivity: true,
      openCount: openProbe.count ?? 0,
      needsGuidanceCount: guidanceProbe.count ?? 0,
      awaitingFirstReplyCount: newProbe.count ?? 0,
      dueDurabilityCount: durabilityProbe.count ?? 0,
    };
  } catch {
    return null;
  }
}

/**
 * Inbox list for an agent — all conversations in their company.
 * RLS filters by company; we just sort and limit here.
 */
/** Statuses whose conversation needs no more work: only the newest of these are listed in the inbox. */
const INBOX_DONE_STATUSES = ["resolved", "closed"] as const;

/**
 * The inbox rows: EVERY conversation still being worked (open, in_conversation, awaiting_customer), paged, plus the
 * newest `doneCap` resolved/closed ones, newest activity first (review 2026-12-14). One capped read by last activity
 * let a busy company's newer closed threads push a waiting customer's open conversation out of the inbox entirely.
 * Throws on any failed read, so the route 500s and the client keeps the prior list instead of flashing empty.
 */
async function readInboxRows(select: string, doneCap: number): Promise<Record<string, unknown>[]> {
  const sb = await createServerClient();
  const [active, done] = await Promise.all([
    fetchAllPaged<Record<string, unknown>>(
      (from, to) =>
        sb
          .from("support_conversations")
          .select(select)
          .not("status", "in", `(${INBOX_DONE_STATUSES.join(",")})`)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .order("id", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>,
      { label: "care inbox (active conversations)", maxRows: 20_000 }
    ),
    sb
      .from("support_conversations")
      .select(select)
      .in("status", [...INBOX_DONE_STATUSES])
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: false })
      .limit(doneCap),
  ]);
  if (done.error) throw done.error;
  const rows = [...active, ...((done.data ?? []) as unknown as Record<string, unknown>[])];
  const at = (r: Record<string, unknown>) => (typeof r.last_message_at === "string" ? Date.parse(r.last_message_at) : -Infinity);
  return rows.sort((x, y) => at(y) - at(x) || String(y.id).localeCompare(String(x.id)));
}

export async function fetchAgentInbox(): Promise<SupportConversation[]> {
  // Distinguish a genuine empty inbox (no error, no rows) from a FETCH FAILURE (throw): swallowing
  // the error as [] made a transient poll error flash the agent's inbox empty (conversations vanish
  // mid-work). The route turns this throw into a 500 so the client keeps the prior conversations.
  return (await readInboxRows("*", 200)).map(mapConversation);
}

/**
 * Single conversation by id — agent view. Includes internal notes
 * (RLS ensures they only see their own company's).
 */
export async function fetchAgentConversation(
  id: string
): Promise<{
  conversation: SupportConversation;
  messages: SupportMessage[];
} | null> {
  const sb = await createServerClient();
  const { data: c, error: cErr } = await sb
    .from("support_conversations")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  // Classify: null = genuine not-found; a transient error must not make a live conversation look deleted
  // (error-as-no-data, INV22 / §3.4). Throw so the route 500s (fail-closed) instead of a false 404.
  if (cErr) throw new Error(`Failed to load the conversation: ${cErr.message}`);
  if (!c) return null;
  // PAGED (review 2026-12-14), as listCareMessagesForCustomer already is: one ascending read stopped at PostgREST's 1000
  // rows and dropped the NEWEST turns of a long thread — the agent view, co-pilot, formulate and dissect all worked from
  // stale history. fetchAllPaged throws on a read error: an empty thread on a transient error would look wiped.
  let msgs: Record<string, unknown>[];
  try {
    msgs = await fetchAllPaged<Record<string, unknown>>(
      (from, to) =>
        sb
          .from("support_messages")
          .select("*")
          .eq("conversation_id", id)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      { label: "agent conversation messages" },
    );
  } catch (e) {
    throw new Error(`Failed to load the conversation messages: ${e instanceof Error ? e.message : String(e)}`);
  }
  return {
    conversation: mapConversation(c),
    messages: msgs.map(mapMessage),
  };
}

/**
 * Agent claims a conversation: assigns themselves, flips status,
 * stops the AI from auto-responding.
 */
/**
 * Another agent changed who holds the conversation between the read this action was decided on and its write
 * (2026-12-21). Thrown instead of overwriting them, so two agents are never both told they own one customer.
 */
// Says what happened and that nothing was saved (2026-12-24). "Refresh to see who has it" asked for a step the inbox
// already takes: it reads the conversation again on this answer, so the new owner is on screen.
export const CONVERSATION_TAKEN_MESSAGE = "Someone else just took this conversation, so nothing was saved.";
export class ConversationTakenError extends Error {
  constructor() {
    super(CONVERSATION_TAKEN_MESSAGE);
    this.name = "ConversationTakenError";
  }
}

/**
 * The write only lands while the conversation is still held by `expected` (null = unassigned). Zero rows changed:
 * if it is now held by someone else, that is a ConversationTakenError; otherwise the write was refused (RLS, a
 * trigger) and the plain failure is thrown, never dressed up as a race.
 */
async function changeHolder(
  sb: Awaited<ReturnType<typeof createServerClient>>,
  conversationId: string,
  expected: string | null,
  patch: Record<string, unknown>,
  context: string,
): Promise<void> {
  let q = sb.from("support_conversations").update(patch).eq("id", conversationId);
  q = expected === null ? q.is("assigned_agent_id", null) : q.eq("assigned_agent_id", expected);
  const { data, error } = await q.select("id");
  if (error) throw new Error(`${context} failed: ${error.message}`);
  if (data && data.length > 0) return;
  const { data: now, error: nowErr } = await sb.from("support_conversations").select("assigned_agent_id").eq("id", conversationId).maybeSingle();
  if (!nowErr && now && ((now as { assigned_agent_id: string | null }).assigned_agent_id ?? null) !== expected) throw new ConversationTakenError();
  throw new Error(`${context} changed zero rows${nowErr ? ` (and the re-read failed: ${nowErr.message})` : ""}.`);
}

export async function claimConversation(args: {
  conversationId: string;
  agentId: string;
  /** Who held it when the claim was decided (null = unassigned). Two agents taking over at once: one wins, the other
   *  gets ConversationTakenError instead of both being told "Claimed" (review 2026-12-21). */
  expectedAssignee: string | null;
}): Promise<void> {
  const sb = await createServerClient();
  // Read the prior AI state so we only post the customer notice when this claim is the
  // moment the AI hands off (ai_responding was still true). If the AI already escalated,
  // the messages route already posted the notice — don't double it (0188 requirement #1).
  const { data: prior, error: priorErr } = await sb
    .from("support_conversations")
    .select("ai_responding")
    .eq("id", args.conversationId)
    .maybeSingle();
  // A failed read posts the notice anyway (review 2026-12-14): the claim turns the AI off, so a customer told nothing
  // would wait in silence; a repeated notice is harmless.
  if (priorErr) console.error(`[care] claim: AI state unreadable conversation=${args.conversationId}: ${priorErr.message}; posting the notice`);
  const wasAiResponding = prior?.ai_responding === true || !!priorErr;

  // Only while it is still held by whoever held it when the claim was decided: the loser of a race is told so, and
  // the customer gets one hand-off notice, not one per agent.
  await changeHolder(sb, args.conversationId, args.expectedAssignee, { assigned_agent_id: args.agentId, ai_responding: false, status: "in_conversation" }, "claimConversation");

  if (wasAiResponding) {
    // Tell the customer a human is taking over. Fire-and-forget: a failed notice must
    // not fail the claim itself (the agent still owns the conversation either way).
    await postSystemMessage({
      conversationId: args.conversationId,
      body: HANDOFF_NOTICE,
    });
  }
}

/**
 * Bulk status change — apply the same status to N conversations
 * in a single UPDATE. Used by the inbox bulk-action bar (e.g.,
 * "Archive 5 selected" maps to bulk status='closed').
 *
 * Soft-archive only: the "delete" bulk operation maps to
 * status='closed' so the row + its event chain stay intact for
 * audit / reopening. Hard deletion isn't exposed at the data
 * layer.
 *
 * Returns the number of rows actually updated so the caller can
 * surface "5 archived" vs "3 of 5 archived" (the difference is
 * usually RLS, which silently drops rows the caller can't write
 * to — better to surface that honestly than to lie).
 */
export async function bulkSetConversationStatus(args: {
  ids: string[];
  status: SupportConversation["status"];
}): Promise<number> {
  if (args.ids.length === 0) return 0;
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_conversations")
    .update({ status: args.status })
    .in("id", args.ids)
    .select("id");
  // §3.4 false-ok (audit 2026-07-09): a swallowed error returned 0, which the route
  // reported as { ok:true, affectedCount:0 } — SUCCESS on a real DB failure. Throw so
  // the route surfaces the failure instead of "0 archived" masking it.
  if (error) throw new Error(`bulkSetConversationStatus failed — ${error.message}`);
  return (data ?? []).length;
}

/**
 * Bulk assign — apply the same targetAgentId (or null to bulk
 * unassign) to N conversations. Same pattern as
 * bulkSetConversationStatus. The route layer is responsible for
 * filtering `ids` to only the conversations the caller is
 * allowed to reassign per the existing permission matrix:
 *   - admin: anything
 *   - agent: own + unclaimed only
 * This function does not enforce that — passing it disallowed
 * ids would still update them. Auth lives at the route.
 */
export async function bulkAssignConversations(args: {
  ids: string[];
  targetAgentId: string | null;
  /** A regular agent's bulk assign (review 2026-12-21): the write itself repeats "unassigned or mine", so a
   *  conversation a colleague claimed after the permission read is left alone and not counted as assigned. */
  onlyUnassignedOrHeldBy?: string;
}): Promise<number> {
  if (args.ids.length === 0) return 0;
  const sb = await createServerClient();
  let q = sb.from("support_conversations").update({ assigned_agent_id: args.targetAgentId }).in("id", args.ids);
  if (args.onlyUnassignedOrHeldBy) q = q.or(`assigned_agent_id.is.null,assigned_agent_id.eq.${args.onlyUnassignedOrHeldBy}`);
  const { data, error } = await q.select("id");
  // §3.4 false-ok (audit 2026-07-09): mirror bulkSetConversationStatus — a swallowed
  // error returned 0 → route's { ok:true, affectedCount:0 } reported success on failure.
  if (error) throw new Error(`bulkAssignConversations failed — ${error.message}`);
  return (data ?? []).length;
}

/**
 * Reassign an already-claimed conversation to a different agent.
 * Differs from claimConversation in three ways:
 *   1. Does NOT touch status — caller picks an already-claimed
 *      conversation that's mid-conversation; reassignment is just
 *      "different human picks it up from here."
 *   2. Does NOT touch ai_responding — the AI's role was already
 *      decided when the original agent claimed.
 *   3. Accepts targetAgentId=null to UNASSIGN (return to the
 *      Unassigned pool).
 *
 * Auth: route layer must verify the caller is a CEO/COO/admin OR
 * the agent currently assigned (a regular agent can hand off
 * their own conversation but can't steal someone else's).
 */
export async function assignConversationToAgent(args: {
  conversationId: string;
  targetAgentId: string | null;
  /** Set for a regular agent (review 2026-12-21): the permission was decided on who held it then, so the write lands
   *  only while that is still true. Left out for an admin, who may reassign anyone's conversation. */
  expectedAssignee?: string | null;
}): Promise<void> {
  const sb = await createServerClient();
  if (args.expectedAssignee !== undefined) {
    await changeHolder(sb, args.conversationId, args.expectedAssignee, { assigned_agent_id: args.targetAgentId }, "assignConversationToAgent");
    return;
  }
  await strictMutate(
    sb
      .from("support_conversations")
      .update({
        assigned_agent_id: args.targetAgentId,
      })
      .eq("id", args.conversationId)
      .select("id"),
    { context: "assignConversationToAgent" }
  );
}

/**
 * Agent posts a reply (or internal note). Internal notes are
 * agent-only — the customer widget never sees them.
 */
export async function postAgentMessage(args: {
  conversationId: string;
  body: string;
  agentId: string;
  isInternalNote?: boolean;
  /** A16 direction 2 — set when the agent invoked Co-Pilot to
   *  draft this message. Persists alongside the message so the
   *  Coach grader can read it when scoring. */
  coPilotReasoning?: string | null;
  coPilotInvoked?: boolean;
  /** 0058 — attachment-kind agent messages carry the file
   *  pointer in media_url (assets-v1://{fileId}). Body is the
   *  file's title; the render path resolves the row + signed
   *  download URL on demand. */
  kind?: "message" | "attachment";
  mediaUrl?: string | null;
  mediaType?: string | null;
}): Promise<SupportMessage | null> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_messages")
    .insert({
      conversation_id: args.conversationId,
      author_type: "agent",
      author_id: args.agentId,
      body: args.body,
      is_internal_note: !!args.isInternalNote,
      co_pilot_reasoning: args.coPilotReasoning ?? null,
      co_pilot_invoked: !!args.coPilotInvoked,
      kind: args.kind ?? "message",
      media_url: args.mediaUrl ?? null,
      media_type: args.mediaType ?? null,
    })
    .select("*")
    .single();
  if (error || !data) return null;
  // After an agent reply, the conversation transitions to
  // 'awaiting_customer' so the inbox surfaces it correctly.
  if (!args.isInternalNote) {
    // The reply is saved; a failed status flip must not un-send it, but it leaves the conversation in the agent
    // queue as unanswered — say so (review 2026-12-14).
    const { error: statusErr } = await sb
      .from("support_conversations")
      .update({ status: "awaiting_customer" })
      .eq("id", args.conversationId);
    if (statusErr) {
      // eslint-disable-next-line no-console
      console.error(
        `[care.postAgentMessage] ALERT status flip to awaiting_customer failed conversationId=${args.conversationId} error=${statusErr.message}`
      );
    }
  }
  return mapMessage(data);
}

/**
 * Agent changes the status of a conversation directly (resolve,
 * close, reopen).
 */
export async function setConversationStatus(args: {
  conversationId: string;
  status: SupportConversation["status"];
}): Promise<{ id: string; status: string }> {
  const sb = await createServerClient();
  const rows = await strictMutate(
    sb
      .from("support_conversations")
      .update({ status: args.status })
      .eq("id", args.conversationId)
      .select("id, status"),
    { context: `setConversationStatus(${args.status})` }
  );
  return rows[0] as { id: string; status: string };
}

// ─── Operational depth (post-0035) ─────────────────────────────

export type SupportTag = {
  id: string;
  companyId: string;
  name: string;
  color: string;
};

export type SupportCustomer = {
  id: string;
  companyId: string;
  email: string | null;
  name: string | null;
  phone: string | null;
  lifetimeValue: number | null;
  signupDate: string | null;
  lastSeenAt: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type ConversationEvent = {
  id: string;
  conversationId: string;
  actorId: string | null;
  actorType: "system" | "agent" | "customer" | "ai";
  eventType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type CannedResponse = {
  id: string;
  companyId: string;
  shortcut: string;
  title: string;
  body: string;
  createdBy: string | null;
  createdAt: string;
};

export type EnrichedConversation = SupportConversation & {
  priority: "urgent" | "high" | "normal" | "low";
  snoozedUntil: string | null;
  // supervisorGuidanceRequestedAt inherited via SupportConversation
  // (was duplicated here when only EnrichedConversation surfaced
  // it; now baseline so removed).
  slaFirstResponseMinutes: number;
  tags: SupportTag[];
  customer: SupportCustomer | null;
};

function mapTag(row: Record<string, unknown>): SupportTag {
  return {
    id: row.id as string,
    companyId: row.company_id as string,
    name: row.name as string,
    color: row.color as string,
  };
}

function mapCustomer(row: Record<string, unknown>): SupportCustomer {
  return {
    id: row.id as string,
    companyId: row.company_id as string,
    email: (row.email as string | null) ?? null,
    name: (row.name as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    lifetimeValue: (row.lifetime_value as number | null) ?? null,
    signupDate: (row.signup_date as string | null) ?? null,
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    createdAt: row.created_at as string,
  };
}

function mapEvent(row: Record<string, unknown>): ConversationEvent {
  return {
    id: row.id as string,
    conversationId: row.conversation_id as string,
    actorId: (row.actor_id as string | null) ?? null,
    actorType: row.actor_type as ConversationEvent["actorType"],
    eventType: row.event_type as string,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    createdAt: row.created_at as string,
  };
}

function mapCanned(row: Record<string, unknown>): CannedResponse {
  return {
    id: row.id as string,
    companyId: row.company_id as string,
    shortcut: row.shortcut as string,
    title: row.title as string,
    body: row.body as string,
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

function mapEnrichedConversation(
  row: Record<string, unknown>
): EnrichedConversation {
  const base = mapConversation(row);
  const tagsRaw = (row.support_conversation_tags ?? []) as Array<{
    support_tags: Record<string, unknown> | null;
  }>;
  const tags = tagsRaw
    .map((t) => (t.support_tags ? mapTag(t.support_tags) : null))
    .filter((t): t is SupportTag => t !== null);
  const customer = row.support_customers
    ? mapCustomer(row.support_customers as Record<string, unknown>)
    : null;
  return {
    // supervisorGuidanceRequestedAt comes through via the base
    // mapConversation now that it's a baseline column (was
    // duplicated here when only EnrichedConversation had it).
    ...base,
    priority: (row.priority as EnrichedConversation["priority"]) ?? "normal",
    snoozedUntil: (row.snoozed_until as string | null) ?? null,
    slaFirstResponseMinutes:
      (row.sla_first_response_minutes as number) ?? 30,
    tags,
    customer,
  };
}

export async function fetchEnrichedInbox(): Promise<EnrichedConversation[]> {
  // Same as fetchAgentInbox: every conversation still being worked plus the newest done ones; a fetch FAILURE throws so
  // the route 500s and the client keeps the prior conversations instead of flashing empty.
  const rows = await readInboxRows(
    `*, support_conversation_tags ( tag_id, support_tags ( id, company_id, name, color ) ), support_customers ( id, company_id, email, name, phone, lifetime_value, signup_date, last_seen_at, metadata, created_at )`,
    500
  );
  return rows.map(mapEnrichedConversation);
}

export async function fetchEnrichedConversation(
  id: string
): Promise<EnrichedConversation | null> {
  const sb = await createServerClient();
  const { data: row, error } = await sb
    .from("support_conversations")
    .select(
      `*, support_conversation_tags ( tag_id, support_tags ( id, company_id, name, color ) ), support_customers ( id, company_id, email, name, phone, lifetime_value, signup_date, last_seen_at, metadata, created_at )`
    )
    .eq("id", id)
    .maybeSingle();
  // Throw on a transient error rather than collapse to null → a false "not found" on a live conversation (§3.4).
  if (error) throw new Error(`Failed to load the conversation: ${error.message}`);
  if (!row) return null;
  return mapEnrichedConversation(row);
}

export async function fetchConversationEvents(
  conversationId: string
): Promise<ConversationEvent[]> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_conversation_events")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  // Error-as-no-data guard: an error would render the audit/event timeline as "nothing happened". Fail closed; reserve [] for a genuinely event-less conversation.
  if (error) throw new Error(`Failed to load the conversation events: ${error.message}`);
  return (data ?? []).map(mapEvent);
}

export async function listTags(): Promise<SupportTag[]> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_tags")
    .select("*")
    .order("name", { ascending: true });
  // Error-as-no-data guard: an empty tag list on error invites the agent to recreate existing tags. Fail closed; reserve [] for a company with no tags.
  if (error) throw new Error(`Failed to load the support tags: ${error.message}`);
  return (data ?? []).map(mapTag);
}

export async function createTag(args: {
  name: string;
  color: string;
  companyId: string;
}): Promise<SupportTag | null> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_tags")
    .insert({ name: args.name, color: args.color, company_id: args.companyId })
    .select("*")
    .single();
  if (error || !data) return null;
  return mapTag(data);
}

// NOTE (audit 2026-07-24): these two are the data layer for applying/removing a tag on a
// conversation, but they are currently UNWIRED — no route or UI calls them (tags are created in
// settings and DISPLAYED on conversations, but there's no apply/remove control). Surfaced for the
// founder as a half-built feature (whether/how tag-apply ships is a product call). Made honest now so
// the eventual apply route can trust them: previously both fire-and-forget'd the write and swallowed
// any error, which would have silently reported success on a failed write (§3.4 "no silent ok=true").
export async function addTagToConversation(args: {
  conversationId: string;
  tagId: string;
  agentId: string;
}): Promise<void> {
  const sb = await createServerClient();
  const { error } = await sb.from("support_conversation_tags").upsert(
    {
      conversation_id: args.conversationId,
      tag_id: args.tagId,
      added_by: args.agentId,
    },
    { onConflict: "conversation_id,tag_id" }
  );
  if (error) throw new Error(`Couldn't add tag to conversation: ${error.message}`);
}

export async function removeTagFromConversation(args: {
  conversationId: string;
  tagId: string;
}): Promise<void> {
  const sb = await createServerClient();
  const { error } = await sb
    .from("support_conversation_tags")
    .delete()
    .eq("conversation_id", args.conversationId)
    .eq("tag_id", args.tagId);
  if (error) throw new Error(`Couldn't remove tag from conversation: ${error.message}`);
}

export async function setConversationPriority(args: {
  conversationId: string;
  priority: "urgent" | "high" | "normal" | "low";
}): Promise<void> {
  const sb = await createServerClient();
  await strictMutate(
    sb
      .from("support_conversations")
      .update({ priority: args.priority })
      .eq("id", args.conversationId)
      .select("id"),
    { context: `setConversationPriority(${args.priority})` }
  );
}

export async function snoozeConversation(args: {
  conversationId: string;
  until: string;
}): Promise<void> {
  const sb = await createServerClient();
  await strictMutate(
    sb
      .from("support_conversations")
      .update({ snoozed_until: args.until })
      .eq("id", args.conversationId)
      .select("id"),
    { context: "snoozeConversation" }
  );
}

export async function unsnoozeConversation(
  conversationId: string
): Promise<void> {
  const sb = await createServerClient();
  await strictMutate(
    sb
      .from("support_conversations")
      .update({ snoozed_until: null })
      .eq("id", conversationId)
      .select("id"),
    { context: "unsnoozeConversation" }
  );
}

/**
 * Flag a conversation as needing supervisor guidance. Sets
 * supervisor_guidance_requested_at to NOW(). Independent of
 * status — the conversation stays in its current customer-flow
 * state (open / awaiting_customer / etc) while the flag is up.
 *
 * The agent inbox "Needs guidance" filter surfaces every
 * conversation with a non-null timestamp. A supervisor reading
 * the inbox sees the request; once they've responded (typically
 * via an internal note in the thread), they call
 * clearSupervisorGuidanceRequest to dismiss it.
 */
export async function requestSupervisorGuidance(
  conversationId: string
): Promise<void> {
  const sb = await createServerClient();
  await strictMutate(
    sb
      .from("support_conversations")
      .update({ supervisor_guidance_requested_at: new Date().toISOString() })
      .eq("id", conversationId)
      .select("id"),
    { context: "requestSupervisorGuidance" }
  );
}

export async function clearSupervisorGuidanceRequest(
  conversationId: string
): Promise<void> {
  const sb = await createServerClient();
  await strictMutate(
    sb
      .from("support_conversations")
      .update({ supervisor_guidance_requested_at: null })
      .eq("id", conversationId)
      .select("id"),
    { context: "clearSupervisorGuidanceRequest" }
  );
}

export async function listCannedResponses(companyId: string): Promise<CannedResponse[]> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_canned_responses")
    .select("*")
    .eq("company_id", companyId)
    .order("shortcut", { ascending: true });
  // An error is not "no shortcuts": the agent would think the team's saved replies were gone.
  if (error) throw new Error(`Failed to load the canned responses: ${error.message}`);
  return (data ?? []).map(mapCanned);
}

export async function createCannedResponse(args: {
  shortcut: string;
  title: string;
  body: string;
  companyId: string;
  createdBy: string;
}): Promise<CannedResponse | "duplicate" | null> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_canned_responses")
    .insert({
      shortcut: args.shortcut,
      title: args.title,
      body: args.body,
      company_id: args.companyId,
      created_by: args.createdBy,
    })
    .select("*")
    .single();
  // unique (company_id, shortcut) — migration 0035. Told apart so the agent learns the name is taken.
  if (error?.code === "23505") return "duplicate";
  if (error || !data) return null;
  return mapCanned(data);
}

// ─── Learning engine (post-0036) ───────────────────────────────

export type SupportResolution = {
  id: string;
  conversationId: string;
  companyId: string;
  capturedBy: string | null;
  issueSummary: string;
  whatWorked: string;
  category: string | null;
  precedentResolutionId: string | null;
  createdAt: string;
};

export type SupportDurabilityCheck = {
  id: string;
  conversationId: string;
  companyId: string;
  resolutionId: string | null;
  scheduledFor: string;
  checkedAt: string | null;
  outcome: "held" | "reopened" | "inconclusive" | null;
  notes: string | null;
};

function mapResolution(row: Record<string, unknown>): SupportResolution {
  return {
    id: row.id as string,
    conversationId: row.conversation_id as string,
    companyId: row.company_id as string,
    capturedBy: (row.captured_by as string | null) ?? null,
    issueSummary: row.issue_summary as string,
    whatWorked: row.what_worked as string,
    category: (row.category as string | null) ?? null,
    precedentResolutionId:
      (row.precedent_resolution_id as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

function mapDurability(row: Record<string, unknown>): SupportDurabilityCheck {
  return {
    id: row.id as string,
    conversationId: row.conversation_id as string,
    companyId: row.company_id as string,
    resolutionId: (row.resolution_id as string | null) ?? null,
    scheduledFor: row.scheduled_for as string,
    checkedAt: (row.checked_at as string | null) ?? null,
    outcome: (row.outcome as SupportDurabilityCheck["outcome"]) ?? null,
    notes: (row.notes as string | null) ?? null,
  };
}

/**
 * Capture the resolution learning for a conversation. Called from
 * the resolution-capture form when an agent marks a conversation
 * resolved. Stores the issue summary + what worked so future
 * conversations can read it.
 */
export async function captureResolution(args: {
  conversationId: string;
  companyId: string;
  capturedBy: string;
  issueSummary: string;
  whatWorked: string;
  category?: string | null;
  precedentResolutionId?: string | null;
}): Promise<SupportResolution | null> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_resolutions")
    .insert({
      conversation_id: args.conversationId,
      company_id: args.companyId,
      captured_by: args.capturedBy,
      issue_summary: args.issueSummary,
      what_worked: args.whatWorked,
      category: args.category ?? null,
      precedent_resolution_id: args.precedentResolutionId ?? null,
    })
    .select("*")
    .single();
  // §3.4 false-ok (audit 2026-07-09): a swallowed error returned null, which the
  // route reported as { resolution: null } with HTTP 200 — SUCCESS on failure, so the
  // agent sees "captured" while nothing landed. Throw so the route surfaces it: this
  // row IS the §3.5 learning RECORD (learn.ts distills held/reopened actions + reasoning
  // from support_resolutions), so losing it silently corrupts the learning corpus.
  //
  // NB (corrected 2026-07-24): the durability CHECK is scheduled by a SEPARATE trigger —
  // trg_schedule_durability_check fires on support_conversations when status→'resolved'
  // (0036), i.e. driven by the route's BEST-EFFORT mark-resolved update, NOT by this
  // insert. So this throw protects the learning record; it does NOT by itself guarantee a
  // check gets scheduled — if the best-effort status update fails, a resolution is captured
  // with no consequence-measurement. See FOUNDER-ACTION-QUEUE 8i.
  if (error) throw new Error(`captureResolution failed — ${error.message}`);
  if (!data) return null;
  return mapResolution(data);
}

/**
 * Phase 7 commit 3 — list resolutions for the knowledge-base
 * surface. §1.1 data-as-asset operationalized as a browsable
 * corpus.
 *
 * Filters: category, capturedBy (agent), outcome (held / reopened
 * / inconclusive). Returns recent first; corpus is small enough
 * today to filter rather than full-text search (§A4 — defer
 * embeddings-based search until the §4 readout shows when the
 * gain is real).
 */
export type KnowledgeResolution = {
  id: string;
  conversationId: string;
  companyId: string;
  capturedBy: string | null;
  capturedByName: string | null;
  issueSummary: string;
  whatWorked: string;
  category: string | null;
  precedentResolutionId: string | null;
  createdAt: string;
  durability: {
    scheduledFor: string;
    checkedAt: string | null;
    outcome: "held" | "reopened" | "inconclusive" | null;
  } | null;
};

export async function listKnowledgeResolutions(args: {
  companyId: string;
  category?: string | null;
  capturedBy?: string | null;
  outcome?: "held" | "reopened" | "inconclusive" | null;
  limit?: number;
}): Promise<{ resolutions: KnowledgeResolution[]; categories: string[] }> {
  const sb = await createServerClient();
  const limit = args.limit ?? 50;

  // The outcome filter runs IN the query (an inner join on the durability check), not after the limit:
  // filtering the newest 50 afterwards returned an empty or short list whenever the matching resolutions
  // were older than the newest 50, though the company had them.
  let query = sb
    .from("support_resolutions")
    .select(
      args.outcome
        ? "*, profiles(full_name), support_durability_checks!inner(outcome)"
        : "*, profiles(full_name)"
    )
    .eq("company_id", args.companyId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (args.outcome) query = query.eq("support_durability_checks.outcome", args.outcome);
  if (args.category) query = query.eq("category", args.category);
  if (args.capturedBy) query = query.eq("captured_by", args.capturedBy);

  const { data: rows, error: rowsErr } = await query;
  // Error-as-no-data guard: an error would blank the institutional-memory knowledge base (false "no memory yet").
  // Fail closed; reserve [] for a genuinely empty corpus. The durability and category reads below fail closed too.
  if (rowsErr) throw new Error(`Failed to load the knowledge resolutions: ${rowsErr.message}`);
  type Row = {
    id: string;
    conversation_id: string;
    company_id: string;
    captured_by: string | null;
    issue_summary: string;
    what_worked: string;
    category: string | null;
    precedent_resolution_id: string | null;
    created_at: string;
    profiles: { full_name: string | null } | null;
  };
  const resolutionRows = (rows ?? []) as unknown as Row[];
  const resolutionIds = resolutionRows.map((r) => r.id);

  // Join durability outcomes — each resolution may have a
  // scheduled check that's still pending or has resolved. A failed read throws: showing every
  // resolution as "no check yet" would read as an unproven playbook.
  const durs =
    resolutionIds.length > 0
      ? await fetchAllPagedIn(
          resolutionIds,
          (chunk, from, to) =>
            sb
              .from("support_durability_checks")
              .select("id, resolution_id, scheduled_for, checked_at, outcome")
              .eq("company_id", args.companyId)
              .in("resolution_id", chunk)
              .order("id", { ascending: true })
              .range(from, to),
          { label: "Failed to load the knowledge durability checks" }
        )
      : [];

  type DurRow = {
    resolution_id: string;
    scheduled_for: string;
    checked_at: string | null;
    outcome: "held" | "reopened" | "inconclusive" | null;
  };
  const durByResolution = new Map<string, DurRow>();
  for (const d of (durs ?? []) as DurRow[]) {
    durByResolution.set(d.resolution_id, d);
  }

  const resolutions: KnowledgeResolution[] = resolutionRows
    .map((r) => {
      const d = durByResolution.get(r.id);
      return {
        id: r.id,
        conversationId: r.conversation_id,
        companyId: r.company_id,
        capturedBy: r.captured_by,
        capturedByName: r.profiles?.full_name ?? null,
        issueSummary: r.issue_summary,
        whatWorked: r.what_worked,
        category: r.category,
        precedentResolutionId: r.precedent_resolution_id,
        createdAt: r.created_at,
        durability: d
          ? {
              scheduledFor: d.scheduled_for,
              checkedAt: d.checked_at,
              outcome: d.outcome,
            }
          : null,
      };
    })
    .filter((r) => {
      if (!args.outcome) return true;
      return r.durability?.outcome === args.outcome;
    });

  // Categories for the filter dropdown — all distinct
  // categories the company has used. Separate cheap query.
  const catRows = await fetchAllPaged(
    (from, to) =>
      sb
        .from("support_resolutions")
        .select("id, category")
        .eq("company_id", args.companyId)
        .not("category", "is", null)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "Failed to load the knowledge categories" }
  );
  type CatRow = { category: string };
  const categories = Array.from(
    new Set(
      ((catRows ?? []) as CatRow[]).map((c) => c.category).filter(Boolean)
    )
  ).sort();

  return { resolutions, categories };
}

/**
 * Find similar resolutions to a given conversation's recent message
 * content. Sprint 5 will swap the LIKE-based search for embeddings;
 * v1 is a keyword match on category + issue summary. Even simple
 * matching surfaces the institutional memory.
 */
export async function findSimilarResolutions(args: {
  companyId: string;
  searchTerms: string[];
  excludeConversationId?: string;
  limit?: number;
}): Promise<SupportResolution[]> {
  const sb = await createServerClient();
  let query = sb
    .from("support_resolutions")
    .select("*")
    .eq("company_id", args.companyId);
  if (args.excludeConversationId) {
    query = query.neq("conversation_id", args.excludeConversationId);
  }
  // Build an OR filter against the issue_summary + category for any
  // of the supplied terms.
  if (args.searchTerms.length > 0) {
    const ors = args.searchTerms
      .filter((t) => t.length > 2)
      .slice(0, 6)
      // sanitize each term before it goes into the raw .or() filter (§A13).
      .map((t) => sanitizeOrIlikeTerm(t))
      .filter((t) => t.length > 0)
      .flatMap((t) => [
        `issue_summary.ilike.%${t}%`,
        `category.ilike.%${t}%`,
      ])
      .join(",");
    if (ors) query = query.or(ors);
  }
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(args.limit ?? 5);
  // An error is not "no precedent": the Co-Pilot and Read panel would present the company as having
  // no institutional memory for this issue. Fail loud.
  if (error) throw new Error(`Failed to load similar resolutions: ${error.message}`);
  return (data ?? []).map(mapResolution);
}

/**
 * Past conversations for the same customer — used in the Read
 * Phase panel to show "this person has been here before."
 */
export async function fetchCustomerPriorConversations(args: {
  customerId: string;
  excludeConversationId: string;
  limit?: number;
}): Promise<
  Array<{
    id: string;
    subject: string | null;
    status: string;
    createdAt: string;
  }>
> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_conversations")
    .select("id, subject, status, created_at")
    .eq("customer_id", args.customerId)
    .neq("id", args.excludeConversationId)
    .order("created_at", { ascending: false })
    .limit(args.limit ?? 5);
  // Error-as-no-data guard: an error would make a RETURNING customer look like a first-timer (the "has been here before" panel blanks). Fail closed; reserve [] for a genuine first contact.
  if (error) throw new Error(`Failed to load the customer's prior conversations: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    subject: (r.subject as string | null) ?? null,
    status: r.status as string,
    createdAt: r.created_at as string,
  }));
}

/**
 * Mark the Read Phase complete for a conversation. The agent
 * pressed "I've read the context, drafting now" — the §0
 * Understanding Gate has been honored.
 */
export async function markReadingComplete(conversationId: string): Promise<void> {
  const sb = await createServerClient();
  const { error } = await sb
    .from("support_conversations")
    .update({ reading_complete_at: new Date().toISOString() })
    .eq("id", conversationId)
    .is("reading_complete_at", null);
  // The route answered ok:true even when the stamp failed, so the Read Phase looked done and was not.
  if (error) throw new Error(`Failed to mark the read phase complete: ${error.message}`);
}

/**
 * Durability checks: list due (scheduled_for <= now, checked_at
 * null) so the inbox can show them.
 */
export async function listDueDurabilityChecks(
  companyId: string
): Promise<SupportDurabilityCheck[]> {
  const sb = await createServerClient();
  // Paged (2026-12-16): one read stopped at 1000, so a backlog past it dropped the newest due checks off the queue.
  const now = new Date().toISOString();
  const { data, error } = await fetchAllPagedResult<Record<string, unknown>>(
    (from, to) =>
      sb
        .from("support_durability_checks")
        .select("*")
        .eq("company_id", companyId)
        .is("checked_at", null)
        .lte("scheduled_for", now)
        .order("scheduled_for", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    { label: "due durability checks" },
  );
  // Error-as-no-data guard: an error would silently show the consequence-loop review queue as empty ("nothing due"). Fail closed; reserve [] for genuinely nothing due.
  if (error) throw new Error(`Failed to load the due durability checks: ${error.message}`);
  return (data ?? []).map(mapDurability);
}

export async function recordDurabilityOutcome(args: {
  checkId: string;
  outcome: "held" | "reopened" | "inconclusive";
  notes?: string;
}): Promise<"recorded" | "already_recorded" | "not_found"> {
  const sb = await createServerClient();
  // WRITE-ONCE (§3.5 / audit 2026-07-09): the durability outcome IS a §3.5
  // consequence metric ("did it reopen?"). Recording it must be one-shot — a
  // second POST would silently overwrite held→reopened, corrupting the held-rate.
  // The due-list only surfaces still-unchecked rows, but this write had NO server
  // guard and always reported success (false-ok). Scope the write to still-unchecked
  // rows (idempotent + race-safe) and report the actual result. Same class as the
  // resolutions-review write-once fix; the care durability table has no freeze
  // trigger, so this code path is the only defense.
  const { data, error } = await sb
    .from("support_durability_checks")
    .update({
      checked_at: new Date().toISOString(),
      outcome: args.outcome,
      notes: args.notes ?? null,
    })
    .eq("id", args.checkId)
    .is("checked_at", null)
    .select("id");
  if (error) throw new Error(error.message);
  if (data && data.length > 0) return "recorded";
  // 0 rows: the check is either not visible to this caller (RLS — wrong company
  // or nonexistent) or already recorded. Distinguish for an honest message; the
  // follow-up read is RLS-scoped, so a peer-tenant id reads as not_found.
  const { data: existing, error: readErr } = await sb
    .from("support_durability_checks")
    .select("id")
    .eq("id", args.checkId)
    .maybeSingle();
  // A failed follow-up read is not "not found": the check may be there and already recorded.
  if (readErr) throw new Error(readErr.message);
  return existing ? "already_recorded" : "not_found";
}

/**
 * Capture the agent's edit of an AI Co-Pilot draft. Called server-
 * side from the agent reply endpoint when the reply was preceded by
 * a Co-Pilot generation. The accumulated corpus teaches the Co-Pilot
 * the company's voice over time.
 */
export async function captureCoPilotEdit(args: {
  conversationId: string;
  companyId: string;
  agentId: string;
  aiDraft: string;
  aiReasoning: string | null;
  agentSent: string;
}): Promise<void> {
  const sb = await createServerClient();
  const { error } = await sb.from("support_ai_co_pilot_edits").insert({
    conversation_id: args.conversationId,
    company_id: args.companyId,
    agent_id: args.agentId,
    ai_draft: args.aiDraft,
    ai_reasoning: args.aiReasoning,
    agent_sent: args.agentSent,
  });
  // The caller logs a capture failure (the learning corpus must not degrade invisibly, §3.6); it can
  // only do that if the failure reaches it.
  if (error) throw new Error(`Failed to capture the Co-Pilot edit: ${error.message}`);
}

/**
 * Agent growth snapshot — durability + edit-magnitude breakdown
 * over the last 30 days. Visible only to the agent themselves
 * (and their leader, in aggregate).
 */
/**
 * AgentGrowthSnapshot — the §A10 self-view shape. Per A10 the
 * agent sees what the leader sees about them, exactly. The
 * leader-aggregate view (Phase 2 commit 2) reads the SAME fields
 * aggregated across the team. No field exists on the leader view
 * that isn't also visible to the agent here.
 *
 * Per §A11 every field below is a COUNT, not a score. Per §A17
 * positive counts (acknowledgments, answers, next steps,
 * durability held) surface FIRST in the UI so the agent reads
 * what they did well before what they're missing. Per §A18 no
 * field is labeled with a verdict adjective ("productive",
 * "poor", "needs improvement") — the agent renders the verdict
 * on whether the pattern is fair.
 */
export type AgentGrowthSnapshot = {
  agentId: string;
  windowDays: number;

  // §1.6 close-the-loop — what landed
  resolutions: number;
  durabilityHeld: number;
  durabilityReopened: number;
  durabilityInconclusive: number;

  // §A16 Co-Pilot interactions
  copilotMinor: number;
  copilotModerate: number;
  copilotMajor: number;
  copilotRewrite: number;

  // §A6 Pillar 2 — transparent presence. The agent reads their
  // own load; the System never sends this to a leader without
  // also showing it to the agent first.
  presence: {
    conversationsClaimed: number;
    repliesSent: number;
    awaitingResponse: number;
  };

  // §A11 Coach v6 aggregates. Counts across all the agent's
  // graded replies in the window. The agent reads the pattern;
  // verdict is theirs.
  coachAggregate: {
    repliesGraded: number;
    acknowledgedCount: number;
    answeredCount: number;
    nextStepCount: number;
    risks: {
      unsupportedAbsolutes: number;
      fabricatedSpecifics: number;
      emptyFiller: number;
    };
  };

  // §A10 parity — the same 4-week Care Quality trajectory the manager Coach Assessment shows about this
  // agent (oldest→newest; null for a week with no graded replies). Closes the A10 shadow-read: without it
  // the manager saw a trajectory the agent could not see about themselves.
  trajectory: Array<number | null>;
};

// ─── Phase 7 §4 readouts — outcome-gated method evolution ────

/**
 * §4 Coach rubric readout — does Coach v6 (count-based) produce
 * more durable resolutions than the prior v5 (verdict-shaped) or
 * ungraded baseline?
 *
 * Constitutional sources (ThinkerThinker.md):
 *   - §A2 — design backwards from the §4 readout. This function
 *     IS the readout the Coach v6 reframe was supposed to be
 *     measured against. Ship-before-readout is the §A2 failure
 *     mode this closes.
 *   - §A3 — anti-game-your-own-evaluation defaults. The
 *     comparison is durability_held rate (downstream consequence),
 *     not "did agents accept the Coach v6 grade" (System
 *     agreement). The latter is forbidden per §A3.
 *   - §A4 — surface uncertainties. The function returns sample
 *     sizes so the user can judge whether the difference is
 *     meaningful. No "Coach v6 wins" claim baked into the data.
 *   - §A11 — counts and rates, never verdicts.
 *   - §A18 — labels in the consumer UI (Phase 7 commit 2)
 *     describe the cohorts ("v6-graded" / "pre-v6") rather than
 *     evaluating them ("better" / "worse").
 *
 * Method:
 *   1. Pull all support_conversations for the company that
 *      have AT LEAST ONE completed durability check in the window
 *   2. For each, look at the agent messages — does any have
 *      coach_counts set? Yes → v6 cohort. Else if any has
 *      coach_grade set (and no v6) → v5 cohort. Else → ungraded.
 *   3. For each cohort: count durability_held vs reopened vs
 *      inconclusive.
 *   4. Return cohort counts + held rates. Confidence tier is the
 *      consumer's call.
 *
 * What this readout does NOT claim
 * ────────────────────────────────
 *   - Controlled comparison. The cohorts aren't randomized;
 *     they reflect when each rubric was active. Confounds
 *     (issue category mix shifts, agent skill drift) are NOT
 *     controlled for. Per §A4 the user sees this caveat.
 *   - Statistical significance. We surface N; the user judges.
 *     The §A4 uncertainty about what threshold counts as
 *     "meaningful" is deferred to the user's outside-view read.
 *   - Forward causation. If v6 cohorts hold durably more, it's
 *     a SIGNAL worth investigating, not proof v6 caused the
 *     improvement.
 */
export type CoachRubricReadout = {
  windowDays: number;
  companyId: string;
  cohorts: {
    v6: ReadoutCohort;
    v5: ReadoutCohort;
    ungraded: ReadoutCohort;
  };
};

export type ReadoutCohort = {
  conversationCount: number;
  durabilityHeld: number;
  durabilityReopened: number;
  durabilityInconclusive: number;
  durabilityHeldRate: number | null; // null when n=0
};

/**
 * Reads every row of a windowed query. PostgREST caps one response at 1000 rows (supabase/config.toml
 * max_rows), so a `.limit(5000)` read silently stopped at 1000 and the readouts and pattern detectors counted
 * only part of the window on an active account. The page callback must give a stable order ending in a unique
 * column. A failed page THROWS with the caller label (fetchAllPaged), so the leadership route 500s instead of
 * showing a partial count; `error` is always null and only keeps the callers result shape.
 */
async function readAllRows<T = Record<string, unknown>>(
  label: string,
  makePage: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
): Promise<{ data: T[]; error: { message: string } | null }> {
  const data = (await fetchAllPaged(makePage, { label })) as T[];
  return { data, error: null };
}

export async function fetchCoachRubricReadout(args: {
  companyId: string;
  windowDays?: number;
}): Promise<CoachRubricReadout> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 60;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  // 1. Conversations with a completed durability check in the window.
  const { data: checks, error: eChecks } = await readAllRows("care coach-rubric readout: durability read", (from, to) =>
    sb
      .from("support_durability_checks")
      .select("conversation_id, outcome")
      .eq("company_id", args.companyId)
      .not("outcome", "is", null)
      .gte("checked_at", since)
      .order("id", { ascending: true })
      .range(from, to)
  );
  // §3.4 honest-error-state (audit 2026-07-09): this is the HEADLINE read. If it
  // failed, do NOT fall through to the empty-cohorts return below as if there were
  // no durability data — throw so the leadership route (which calls this via
  // Promise.all with no try/catch) 500s and the page's existing error state fires,
  // instead of showing a false "no activity" readout.
  if (eChecks) {
    throw new Error(`care coach-rubric readout: durability read failed — ${eChecks.message}`);
  }

  type CheckRow = {
    conversation_id: string;
    outcome: "held" | "reopened" | "inconclusive";
  };
  const checkRows = (checks ?? []) as CheckRow[];

  if (checkRows.length === 0) {
    const empty: ReadoutCohort = {
      conversationCount: 0,
      durabilityHeld: 0,
      durabilityReopened: 0,
      durabilityInconclusive: 0,
      durabilityHeldRate: null,
    };
    return {
      windowDays,
      companyId: args.companyId,
      cohorts: { v6: empty, v5: { ...empty }, ungraded: { ...empty } },
    };
  }

  const conversationIds = Array.from(
    new Set(checkRows.map((c) => c.conversation_id))
  );

  // 2. Look at agent messages on those conversations to classify
  // each conversation's rubric version.
  // Page the FULL set: this is unbounded across MANY conversations, and PostgREST caps a single response at
  // 1000 rows — which would silently drop agent messages on an active account and misclassify every
  // conversation past the cap as "ungraded" (a §3.5 measure-the-wrong-thing bug on exactly the readout that
  // grades the method). Stable `id` order → range pagination returns every row exactly once; fetchAllPaged
  // throws on a read error (same fail-loud posture as the previous eMsgs throw).
  type MsgRow = {
    conversation_id: string;
    coach_counts: unknown | null;
    coach_grade: string | null;
  };
  const msgRows = (await fetchAllPagedIn(
    conversationIds,
    (chunk, from, to) =>
      sb
        .from("support_messages")
        .select("conversation_id, coach_counts, coach_grade")
        .in("conversation_id", chunk)
        .eq("author_type", "agent")
        .eq("is_internal_note", false)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "care coach-rubric message classification read" }
  )) as MsgRow[];

  type Bucket = "v6" | "v5" | "ungraded";
  const cohortByConv = new Map<string, Bucket>();
  for (const m of msgRows) {
    const current = cohortByConv.get(m.conversation_id) ?? "ungraded";
    let next: Bucket = current;
    if (m.coach_counts !== null && m.coach_counts !== undefined) {
      next = "v6"; // v6 wins regardless
    } else if (
      m.coach_grade !== null &&
      m.coach_grade !== undefined &&
      current === "ungraded"
    ) {
      next = "v5";
    }
    if (rank(next) > rank(current)) {
      cohortByConv.set(m.conversation_id, next);
    } else if (!cohortByConv.has(m.conversation_id)) {
      cohortByConv.set(m.conversation_id, current);
    }
  }
  // Conversations with no agent messages at all also count as
  // ungraded — they show up in checks but never had a rubric
  // applied (rare; defensive).
  for (const id of conversationIds) {
    if (!cohortByConv.has(id)) cohortByConv.set(id, "ungraded");
  }

  // 3. Aggregate.
  const init = (): ReadoutCohort => ({
    conversationCount: 0,
    durabilityHeld: 0,
    durabilityReopened: 0,
    durabilityInconclusive: 0,
    durabilityHeldRate: null,
  });
  const cohorts: Record<Bucket, ReadoutCohort> = {
    v6: init(),
    v5: init(),
    ungraded: init(),
  };

  const counted = new Set<string>();
  for (const c of checkRows) {
    const b = cohortByConv.get(c.conversation_id) ?? "ungraded";
    if (!counted.has(c.conversation_id)) {
      cohorts[b].conversationCount += 1;
      counted.add(c.conversation_id);
    }
    if (c.outcome === "held") cohorts[b].durabilityHeld += 1;
    else if (c.outcome === "reopened") cohorts[b].durabilityReopened += 1;
    else if (c.outcome === "inconclusive")
      cohorts[b].durabilityInconclusive += 1;
  }
  for (const b of ["v6", "v5", "ungraded"] as const) {
    const k = cohorts[b];
    const totalChecks =
      k.durabilityHeld + k.durabilityReopened + k.durabilityInconclusive;
    k.durabilityHeldRate =
      totalChecks > 0 ? k.durabilityHeld / totalChecks : null;
  }

  return {
    windowDays,
    companyId: args.companyId,
    cohorts,
  };
}

function rank(b: "v6" | "v5" | "ungraded"): number {
  return b === "v6" ? 2 : b === "v5" ? 1 : 0;
}

/**
 * §4 Voice value readout — Phase 9 commit 2.
 *
 * The hypothesis under test: do conversations that used voice
 * (at least one customer message arrived via STT) reach
 * resolution durably at comparable or better rates than text-
 * only?
 *
 * Same shape as the Co-Pilot value readout: bucket conversations
 * by whether ANY of their customer messages had medium='voice',
 * compute durability_held rate per bucket.
 *
 * Constitutional sources (consulted per §0.1):
 *   - §A2 — this readout closes the §A2 design-backwards loop
 *     for the voice reframe shipped in commit 1.
 *   - §A3 — measures downstream consequence (durability), not
 *     System agreement (e.g., "did the customer use the voice
 *     feature").
 *   - §A4 — sample sizes surfaced; UI confidence tier handles
 *     the threshold judgment.
 *   - §A11 — counts and rates, never verdicts.
 *   - §A18 — comparison is across MEDIUMS (voice vs text), not
 *     agents.
 */
export type VoiceValueReadout = {
  windowDays: number;
  companyId: string;
  cohorts: {
    voiceUsed: ReadoutCohort;
    voiceNotUsed: ReadoutCohort;
  };
};

export async function fetchVoiceValueReadout(args: {
  companyId: string;
  windowDays?: number;
}): Promise<VoiceValueReadout> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 60;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: checks, error: eChecks } = await readAllRows("care voice-value readout: durability read", (from, to) =>
    sb
      .from("support_durability_checks")
      .select("conversation_id, outcome")
      .eq("company_id", args.companyId)
      .not("outcome", "is", null)
      .gte("checked_at", since)
      .order("id", { ascending: true })
      .range(from, to)
  );
  // §3.4 honest-error-state: headline read — throw on failure so the leadership
  // route 500s (no try/catch on its Promise.all) instead of falling through to a
  // false "no data" empty readout.
  if (eChecks) {
    throw new Error(`care voice-value readout: durability read failed — ${eChecks.message}`);
  }

  type CheckRow = {
    conversation_id: string;
    outcome: "held" | "reopened" | "inconclusive";
  };
  const checkRows = (checks ?? []) as CheckRow[];

  const init = (): ReadoutCohort => ({
    conversationCount: 0,
    durabilityHeld: 0,
    durabilityReopened: 0,
    durabilityInconclusive: 0,
    durabilityHeldRate: null,
  });
  if (checkRows.length === 0) {
    return {
      windowDays,
      companyId: args.companyId,
      cohorts: { voiceUsed: init(), voiceNotUsed: init() },
    };
  }

  const conversationIds = Array.from(
    new Set(checkRows.map((c) => c.conversation_id))
  );

  // Classify each conversation: voiceUsed = ANY customer message
  // had medium='voice'.
  // Page the FULL set (see fetchCoachRubricReadout): unbounded across many conversations truncates at 1000,
  // misclassifying every conversation past the cap as voiceNotUsed. Stable `id` order → complete; fetchAllPaged
  // also fails loud on a read error (the previous read swallowed the error into an empty result — §3.4).
  type MsgRow = { conversation_id: string; medium: string | null };
  const msgs = (await fetchAllPagedIn(
    conversationIds,
    (chunk, from, to) =>
      sb
        .from("support_messages")
        .select("conversation_id, medium")
        .in("conversation_id", chunk)
        .eq("author_type", "customer")
        .order("id", { ascending: true })
        .range(from, to),
    { label: "care voice-value message read" }
  )) as MsgRow[];
  const voiceByConv = new Set<string>();
  for (const m of msgs) {
    if (m.medium === "voice") voiceByConv.add(m.conversation_id);
  }

  const cohorts = { voiceUsed: init(), voiceNotUsed: init() };
  const counted = new Set<string>();
  for (const c of checkRows) {
    const bucket = voiceByConv.has(c.conversation_id)
      ? cohorts.voiceUsed
      : cohorts.voiceNotUsed;
    if (!counted.has(c.conversation_id)) {
      bucket.conversationCount += 1;
      counted.add(c.conversation_id);
    }
    if (c.outcome === "held") bucket.durabilityHeld += 1;
    else if (c.outcome === "reopened") bucket.durabilityReopened += 1;
    else if (c.outcome === "inconclusive") bucket.durabilityInconclusive += 1;
  }
  for (const b of [cohorts.voiceUsed, cohorts.voiceNotUsed]) {
    const total =
      b.durabilityHeld + b.durabilityReopened + b.durabilityInconclusive;
    b.durabilityHeldRate = total > 0 ? b.durabilityHeld / total : null;
  }

  return { windowDays, companyId: args.companyId, cohorts };
}

/**
 * §4 Co-Pilot value readout — do Co-Pilot-assisted replies
 * produce more durable resolutions than unassisted?
 *
 * The co_pilot_invoked column on support_messages was added in
 * migration 0040 specifically so this comparison would be
 * possible without retrospective inference. The readout splits
 * conversations by whether ANY of their agent replies were
 * Co-Pilot-assisted.
 *
 * Same §A2/§A3/§A4 disciplines as the Coach rubric readout.
 * Same caveats: not controlled, not significant, signal not
 * causation.
 */
export type CoPilotValueReadout = {
  windowDays: number;
  companyId: string;
  cohorts: {
    coPilotUsed: ReadoutCohort;
    coPilotNotUsed: ReadoutCohort;
  };
};

export async function fetchCoPilotValueReadout(args: {
  companyId: string;
  windowDays?: number;
}): Promise<CoPilotValueReadout> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 60;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: checks, error: eChecks } = await readAllRows("care co-pilot-value readout: durability read", (from, to) =>
    sb
      .from("support_durability_checks")
      .select("conversation_id, outcome")
      .eq("company_id", args.companyId)
      .not("outcome", "is", null)
      .gte("checked_at", since)
      .order("id", { ascending: true })
      .range(from, to)
  );
  // §3.4 honest-error-state: headline read — throw on failure (leadership route
  // 500s via its no-try/catch Promise.all) instead of a false empty readout.
  if (eChecks) {
    throw new Error(`care co-pilot-value readout: durability read failed — ${eChecks.message}`);
  }

  type CheckRow = {
    conversation_id: string;
    outcome: "held" | "reopened" | "inconclusive";
  };
  const checkRows = (checks ?? []) as CheckRow[];

  const init = (): ReadoutCohort => ({
    conversationCount: 0,
    durabilityHeld: 0,
    durabilityReopened: 0,
    durabilityInconclusive: 0,
    durabilityHeldRate: null,
  });
  if (checkRows.length === 0) {
    return {
      windowDays,
      companyId: args.companyId,
      cohorts: { coPilotUsed: init(), coPilotNotUsed: init() },
    };
  }

  const conversationIds = Array.from(
    new Set(checkRows.map((c) => c.conversation_id))
  );

  // Classify by ANY agent reply with co_pilot_invoked=true. Page the FULL set (see fetchCoachRubricReadout):
  // unbounded across many conversations truncates at 1000, misclassifying conversations past the cap as
  // coPilotNotUsed. Stable `id` order → complete; fetchAllPaged fails loud on a read error.
  type MsgRow = {
    conversation_id: string;
    co_pilot_invoked: boolean | null;
  };
  const msgs = (await fetchAllPagedIn(
    conversationIds,
    (chunk, from, to) =>
      sb
        .from("support_messages")
        .select("conversation_id, co_pilot_invoked")
        .in("conversation_id", chunk)
        .eq("author_type", "agent")
        .eq("is_internal_note", false)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "care co-pilot-usage message read" }
  )) as MsgRow[];
  const coPilotByConv = new Set<string>();
  for (const m of msgs) {
    if (m.co_pilot_invoked) coPilotByConv.add(m.conversation_id);
  }

  const cohorts = {
    coPilotUsed: init(),
    coPilotNotUsed: init(),
  };
  const counted = new Set<string>();
  for (const c of checkRows) {
    const bucket = coPilotByConv.has(c.conversation_id)
      ? cohorts.coPilotUsed
      : cohorts.coPilotNotUsed;
    if (!counted.has(c.conversation_id)) {
      bucket.conversationCount += 1;
      counted.add(c.conversation_id);
    }
    if (c.outcome === "held") bucket.durabilityHeld += 1;
    else if (c.outcome === "reopened") bucket.durabilityReopened += 1;
    else if (c.outcome === "inconclusive") bucket.durabilityInconclusive += 1;
  }
  for (const b of [cohorts.coPilotUsed, cohorts.coPilotNotUsed]) {
    const total =
      b.durabilityHeld + b.durabilityReopened + b.durabilityInconclusive;
    b.durabilityHeldRate = total > 0 ? b.durabilityHeld / total : null;
  }

  return { windowDays, companyId: args.companyId, cohorts };
}

/**
 * §4 Routing readout — do auto-routed conversations resolve
 * with comparable durability to manually-claimed ones?
 *
 * The routing_method column on support_conversations (added in
 * migration 0042) makes this comparison possible. Per §A18 we
 * are NOT comparing per-agent — we're comparing routing METHOD.
 */
export type RoutingReadout = {
  windowDays: number;
  companyId: string;
  cohorts: {
    autoRouted: ReadoutCohort;
    manualClaim: ReadoutCohort;
    unrouted: ReadoutCohort;
  };
};

export async function fetchRoutingReadout(args: {
  companyId: string;
  windowDays?: number;
}): Promise<RoutingReadout> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 60;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: checks, error: eChecks } = await readAllRows("care routing readout: durability read", (from, to) =>
    sb
      .from("support_durability_checks")
      .select("conversation_id, outcome")
      .eq("company_id", args.companyId)
      .not("outcome", "is", null)
      .gte("checked_at", since)
      .order("id", { ascending: true })
      .range(from, to)
  );
  // §3.4 honest-error-state: headline read — throw on failure (leadership route
  // 500s via its no-try/catch Promise.all) instead of a false empty readout.
  if (eChecks) {
    throw new Error(`care routing readout: durability read failed — ${eChecks.message}`);
  }

  type CheckRow = {
    conversation_id: string;
    outcome: "held" | "reopened" | "inconclusive";
  };
  const checkRows = (checks ?? []) as CheckRow[];

  const init = (): ReadoutCohort => ({
    conversationCount: 0,
    durabilityHeld: 0,
    durabilityReopened: 0,
    durabilityInconclusive: 0,
    durabilityHeldRate: null,
  });
  if (checkRows.length === 0) {
    return {
      windowDays,
      companyId: args.companyId,
      cohorts: {
        autoRouted: init(),
        manualClaim: init(),
        unrouted: init(),
      },
    };
  }

  const conversationIds = Array.from(
    new Set(checkRows.map((c) => c.conversation_id))
  );

  // IN_CHUNK ids a request, paged by id (2026-12-10): up to 5000 conversation ids in one request is past the ~390-id
  // URL limit measured on production; the read failed and its error was ignored, so every conversation fell into
  // the "no data" bucket. A failed read now throws, like the headline read above.
  const convs = await fetchAllPagedIn<Record<string, unknown>>(
    conversationIds,
    (chunk, from, to) => sb.from("support_conversations").select("id, routing_method").in("id", chunk).order("id", { ascending: true }).range(from, to),
    { label: "care conversations read" },
  );

  type ConvRow = { id: string; routing_method: string | null };
  const methodByConv = new Map<string, string | null>();
  for (const c of (convs ?? []) as ConvRow[]) {
    methodByConv.set(c.id, c.routing_method);
  }

  const cohorts = {
    autoRouted: init(),
    manualClaim: init(),
    unrouted: init(),
  };
  const counted = new Set<string>();
  for (const c of checkRows) {
    const method = methodByConv.get(c.conversation_id) ?? null;
    const bucket =
      method === "auto_least_loaded"
        ? cohorts.autoRouted
        : method === "manual_claim" || method === "manual_assign"
          ? cohorts.manualClaim
          : cohorts.unrouted;
    if (!counted.has(c.conversation_id)) {
      bucket.conversationCount += 1;
      counted.add(c.conversation_id);
    }
    if (c.outcome === "held") bucket.durabilityHeld += 1;
    else if (c.outcome === "reopened") bucket.durabilityReopened += 1;
    else if (c.outcome === "inconclusive") bucket.durabilityInconclusive += 1;
  }
  for (const b of [
    cohorts.autoRouted,
    cohorts.manualClaim,
    cohorts.unrouted,
  ]) {
    const total =
      b.durabilityHeld + b.durabilityReopened + b.durabilityInconclusive;
    b.durabilityHeldRate = total > 0 ? b.durabilityHeld / total : null;
  }

  return { windowDays, companyId: args.companyId, cohorts };
}

/**
 * §4 SLA + durability backstop readout — Phase 8 commit 1.
 *
 * The category claim this readout proves: meeting a first-
 * response SLA is incomplete if the resolution reopens. The
 * "fully honored" rate (first-response met AND durability held)
 * is the honest measure of customer success; the standard SLA
 * metric is the comparison.
 *
 * Constitutional sources:
 *   - §A2 — this readout IS the §4 evidence for the
 *     "SLA + durability backstop" constitutional reframe.
 *   - §A3 — measures downstream consequence (durability), not
 *     System agreement.
 *   - §A4 — sample sizes surfaced, confidence tier in the UI.
 *   - §A11 — counts and rates, never verdicts.
 *   - §A18 — no per-agent breakdown. The comparison is across
 *     METRICS not agents.
 *   - §1.6 close-the-loop — the readout connects first response
 *     (start) to durability (end) into a single honest metric.
 *
 * For each conversation that was resolved AND had a completed
 * durability check in the window:
 *   - firstResponseMet — first_response_at − first_message_at ≤
 *     sla_first_response_minutes
 *   - durabilityHeld — durability_check.outcome === 'held'
 *   - fullyHonored — both
 *   - falseSlaSuccesses — firstResponseMet AND durability =
 *     reopened. THIS is the failure mode the standard SLA hides.
 */
export type SlaWithDurabilityReadout = {
  windowDays: number;
  companyId: string;
  totalConversations: number;
  firstResponseMet: number;
  firstResponseMetRate: number | null;
  durabilityHeld: number;
  durabilityHeldRate: number | null;
  fullyHonored: number;
  fullyHonoredRate: number | null;
  /** First response met but durability reopened — the standard-
   *  SLA blind spot. THIS is the number that proves the
   *  constitutional reframe matters. */
  falseSlaSuccesses: number;
  falseSlaSuccessesRate: number | null;
};

export async function fetchSlaWithDurabilityReadout(args: {
  companyId: string;
  windowDays?: number;
}): Promise<SlaWithDurabilityReadout> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 60;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  // Pull resolved-with-durability-checked conversations in the window.
  const { data: checks, error: eChecks } = await readAllRows("care SLA readout: durability read", (from, to) =>
    sb
      .from("support_durability_checks")
      .select("conversation_id, outcome")
      .eq("company_id", args.companyId)
      .not("outcome", "is", null)
      .gte("checked_at", since)
      .order("id", { ascending: true })
      .range(from, to)
  );
  // §3.4 honest-error-state: headline read — throw on failure (leadership route
  // 500s via its no-try/catch Promise.all) instead of a false empty readout.
  if (eChecks) {
    throw new Error(`care SLA readout: durability read failed — ${eChecks.message}`);
  }

  type CheckRow = {
    conversation_id: string;
    outcome: "held" | "reopened" | "inconclusive";
  };
  const checkRows = (checks ?? []) as CheckRow[];
  if (checkRows.length === 0) {
    return {
      windowDays,
      companyId: args.companyId,
      totalConversations: 0,
      firstResponseMet: 0,
      firstResponseMetRate: null,
      durabilityHeld: 0,
      durabilityHeldRate: null,
      fullyHonored: 0,
      fullyHonoredRate: null,
      falseSlaSuccesses: 0,
      falseSlaSuccessesRate: null,
    };
  }

  const conversationIds = Array.from(
    new Set(checkRows.map((c) => c.conversation_id))
  );

  // IN_CHUNK ids a request, paged by id (2026-12-10): up to 5000 conversation ids in one request is past the ~390-id
  // URL limit measured on production; the read failed and its error was ignored, so every conversation fell into
  // the "no data" bucket. A failed read now throws, like the headline read above.
  const convs = await fetchAllPagedIn<Record<string, unknown>>(
    conversationIds,
    (chunk, from, to) => sb.from("support_conversations").select("id, first_message_at, first_response_at, sla_first_response_minutes").in("id", chunk).order("id", { ascending: true }).range(from, to),
    { label: "care conversations read" },
  );

  type ConvRow = {
    id: string;
    first_message_at: string | null;
    first_response_at: string | null;
    sla_first_response_minutes: number | null;
  };
  const convByConv = new Map<string, ConvRow>();
  for (const c of (convs ?? []) as ConvRow[]) {
    convByConv.set(c.id, c);
  }

  // Dedupe to one row per conversation (a conversation has
  // exactly one durability check after 0036's auto-schedule).
  const seen = new Set<string>();
  let firstResponseMet = 0;
  let durabilityHeld = 0;
  let fullyHonored = 0;
  let falseSlaSuccesses = 0;
  let totalConversations = 0;

  for (const c of checkRows) {
    if (seen.has(c.conversation_id)) continue;
    seen.add(c.conversation_id);
    totalConversations += 1;

    const conv = convByConv.get(c.conversation_id);
    const slaMinutes = conv?.sla_first_response_minutes ?? 60;
    const responseMet =
      conv?.first_message_at &&
      conv?.first_response_at &&
      new Date(conv.first_response_at).getTime() -
        new Date(conv.first_message_at).getTime() <=
        slaMinutes * 60_000;
    const held = c.outcome === "held";

    if (responseMet) firstResponseMet += 1;
    if (held) durabilityHeld += 1;
    if (responseMet && held) fullyHonored += 1;
    if (responseMet && c.outcome === "reopened") falseSlaSuccesses += 1;
  }

  const rate = (n: number, d: number) => (d > 0 ? n / d : null);

  return {
    windowDays,
    companyId: args.companyId,
    totalConversations,
    firstResponseMet,
    firstResponseMetRate: rate(firstResponseMet, totalConversations),
    durabilityHeld,
    durabilityHeldRate: rate(durabilityHeld, totalConversations),
    fullyHonored,
    fullyHonoredRate: rate(fullyHonored, totalConversations),
    falseSlaSuccesses,
    falseSlaSuccessesRate: rate(falseSlaSuccesses, totalConversations),
  };
}

/**
 * §4 Pattern-resolution readout — Phase 8 commit 2.
 *
 * The constitutional question this answers: does a detected
 * pattern's existence accelerate resolution AFTER it was
 * surfaced (vs BEFORE, when the team had no compounding
 * institutional knowledge for that category)?
 *
 * Method (per pattern category):
 *   1. Sort all resolutions in the category by created_at
 *   2. The "pattern formed at" cutoff = the 3rd resolution's
 *      created_at — the moment it crossed the §3.2 threshold
 *      and the team had three precedents to draw on. Categories
 *      with < 3 resolutions ever are skipped (no pattern yet).
 *   3. For all conversations with resolutions in this category:
 *      - Bucket BEFORE if resolved_at < cutoff
 *      - Bucket AT/AFTER if resolved_at >= cutoff
 *   4. For each bucket: count + median time-to-resolve +
 *      durability_held rate
 *
 * §A4 uncertainties surfaced in the UI:
 *   - Confound: "before" conversations are earlier-in-time
 *     resolutions and may reflect general team inexperience,
 *     not just the absence of pattern memory.
 *   - The 3rd-resolution cutoff is itself an §A4 choice. The §4
 *     readout will refine.
 *
 * §A11 — counts and rates. The user renders the verdict on
 * whether the difference is meaningful per pattern.
 * §A18 — no per-agent breakdown. Patterns are team properties.
 */
export type PatternResolutionReadout = {
  windowDays: number;
  companyId: string;
  patterns: Array<{
    category: string;
    patternFormedAt: string;
    totalResolutions: number;
    before: PatternBucket;
    after: PatternBucket;
  }>;
};

export type PatternBucket = {
  conversationCount: number;
  medianTimeToResolveMinutes: number | null;
  durabilityHeld: number;
  durabilityChecked: number;
  durabilityHeldRate: number | null;
};

export async function fetchPatternResolutionReadout(args: {
  companyId: string;
  windowDays?: number;
}): Promise<PatternResolutionReadout> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 90;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  // 1. Pull all resolutions for the company in the window.
  const { data: resolutionRows, error: eResolutions } = await readAllRows("care pattern-resolution readout: resolutions read", (from, to) =>
    sb
      .from("support_resolutions")
      .select("id, conversation_id, category, created_at")
      .eq("company_id", args.companyId)
      .not("category", "is", null)
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  // §3.4 honest-error-state: headline read — throw on failure (leadership route
  // 500s via its no-try/catch Promise.all) instead of a false empty readout.
  if (eResolutions) {
    throw new Error(`care pattern-resolution readout: resolutions read failed — ${eResolutions.message}`);
  }

  type ResRow = {
    id: string;
    conversation_id: string;
    category: string;
    created_at: string;
  };
  const resRows = (resolutionRows ?? []) as ResRow[];

  // 2. Group by category, find the 3rd-resolution cutoff.
  type CategoryGroup = {
    cutoff: string;
    resolutions: ResRow[];
  };
  const byCategory = new Map<string, CategoryGroup>();
  const allByCategory = new Map<string, ResRow[]>();
  for (const r of resRows) {
    const arr = allByCategory.get(r.category) ?? [];
    arr.push(r);
    allByCategory.set(r.category, arr);
  }
  for (const [category, arr] of allByCategory) {
    if (arr.length < 3) continue;
    // arr is already sorted by created_at asc.
    byCategory.set(category, {
      cutoff: arr[2]!.created_at,
      resolutions: arr,
    });
  }

  if (byCategory.size === 0) {
    return { windowDays, companyId: args.companyId, patterns: [] };
  }

  // 3. Pull the conversations for all the resolutions we're
  //    grouping. We need first_message_at + resolved_at to
  //    compute time-to-resolve.
  const conversationIds = Array.from(
    new Set(
      Array.from(byCategory.values()).flatMap((g) =>
        g.resolutions.map((r) => r.conversation_id)
      )
    )
  );
  // IN_CHUNK ids a request, paged by id (2026-12-10): up to 5000 conversation ids in one request is past the ~390-id
  // URL limit measured on production; the read failed and its error was ignored, so every conversation fell into
  // the "no data" bucket. A failed read now throws, like the headline read above.
  const convs = await fetchAllPagedIn<Record<string, unknown>>(
    conversationIds,
    (chunk, from, to) => sb.from("support_conversations").select("id, first_message_at, resolved_at").in("id", chunk).order("id", { ascending: true }).range(from, to),
    { label: "care conversations read" },
  );

  type ConvRow = {
    id: string;
    first_message_at: string | null;
    resolved_at: string | null;
  };
  const convById = new Map<string, ConvRow>();
  for (const c of (convs ?? []) as ConvRow[]) {
    convById.set(c.id, c);
  }

  // 4. Pull durability checks for the same conversations. Page the FULL set (see fetchCoachRubricReadout):
  // unbounded across many conversations truncates at 1000, so conversations past the cap would drop out of
  // durByConv and read as "no durability" — undercounting held/reopened in the before/after buckets. Stable
  // `id` order → complete; fetchAllPaged fails loud on a read error.
  type DurRow = {
    conversation_id: string;
    outcome: "held" | "reopened" | "inconclusive";
  };
  const durs = (await fetchAllPagedIn(
    conversationIds,
    (chunk, from, to) =>
      sb
        .from("support_durability_checks")
        .select("conversation_id, outcome")
        .in("conversation_id", chunk)
        .not("outcome", "is", null)
        .order("id", { ascending: true })
        .range(from, to),
    { label: "care durability-checks read" }
  )) as DurRow[];
  const durByConv = new Map<string, DurRow>();
  for (const d of durs) {
    durByConv.set(d.conversation_id, d);
  }

  // 5. For each category group: bucket before/after by
  //    resolved_at vs cutoff. Aggregate stats per bucket.
  const initBucket = (): PatternBucket => ({
    conversationCount: 0,
    medianTimeToResolveMinutes: null,
    durabilityHeld: 0,
    durabilityChecked: 0,
    durabilityHeldRate: null,
  });
  const computeMedian = (xs: number[]): number | null => {
    if (xs.length === 0) return null;
    const sorted = [...xs].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 0) {
      return (sorted[mid - 1]! + sorted[mid]!) / 2;
    }
    return sorted[mid]!;
  };

  const patterns: PatternResolutionReadout["patterns"] = [];

  for (const [category, group] of byCategory) {
    const before = initBucket();
    const after = initBucket();
    const beforeTimes: number[] = [];
    const afterTimes: number[] = [];

    const seen = new Set<string>();
    for (const r of group.resolutions) {
      if (seen.has(r.conversation_id)) continue;
      seen.add(r.conversation_id);
      const conv = convById.get(r.conversation_id);
      if (!conv) continue;

      const beforePattern = r.created_at < group.cutoff;
      const bucket = beforePattern ? before : after;
      const times = beforePattern ? beforeTimes : afterTimes;

      bucket.conversationCount += 1;
      if (conv.first_message_at && conv.resolved_at) {
        const minutes =
          (new Date(conv.resolved_at).getTime() -
            new Date(conv.first_message_at).getTime()) /
          60_000;
        if (minutes >= 0) times.push(minutes);
      }
      const d = durByConv.get(r.conversation_id);
      if (d) {
        bucket.durabilityChecked += 1;
        if (d.outcome === "held") bucket.durabilityHeld += 1;
      }
    }

    before.medianTimeToResolveMinutes = computeMedian(beforeTimes);
    after.medianTimeToResolveMinutes = computeMedian(afterTimes);
    before.durabilityHeldRate =
      before.durabilityChecked > 0
        ? before.durabilityHeld / before.durabilityChecked
        : null;
    after.durabilityHeldRate =
      after.durabilityChecked > 0
        ? after.durabilityHeld / after.durabilityChecked
        : null;

    patterns.push({
      category,
      patternFormedAt: group.cutoff,
      totalResolutions: group.resolutions.length,
      before,
      after,
    });
  }

  // Sort by total resolutions desc — leaders see the biggest
  // patterns first.
  patterns.sort((a, b) => b.totalResolutions - a.totalResolutions);

  return { windowDays, companyId: args.companyId, patterns };
}

// ─── Phase 5 routing — agent presence + auto-routing ─────────

/**
 * Phase 5: route a freshly-created conversation to the best
 * available agent OR mark it as unrouted.
 *
 * Picks an agent where:
 *   - status = 'online' (per §A6 Pillar 2 transparent presence)
 *   - the channel is in their settings.channels list
 *   - their currently-open conversation count < max_concurrent
 *
 * Among eligible, picks the least-loaded (fewest open
 * conversations). Ties broken by oldest last_seen_at (oldest
 * waited longest — fair distribution).
 *
 * Per §A18 the routing decision is recorded as a routing_method
 * (auto_least_loaded vs unrouted), never as a verdict on which
 * agent is "best." The least-loaded heuristic surfaces capacity,
 * not performance.
 *
 * When auto-routed:
 *   - assigned_agent_id is set
 *   - ai_responding is flipped off (agent takes the conversation)
 *   - status moves to in_conversation
 *
 * When unrouted (no eligible agent):
 *   - assigned_agent_id stays null
 *   - ai_responding stays true (AI handles first-response while
 *     the conversation waits in the Unassigned inbox view)
 */
/** An agent counts as present for routing only if their inbox sent a heartbeat this recently (it polls every 45 s). */
export const ROUTING_PRESENCE_FRESH_MS = 3 * 60_000;

/**
 * Which of these people may hold a C.A.R.E conversation in this company, by the one access verdict
 * (deriveCareAccess, §2.2): in the company, not removed, a support agent or an admin. Throws on a failed read —
 * an unknown answer must not route or assign a customer to someone.
 */
export async function careAgentsAmong(companyId: string, ids: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (ids.length === 0) return out;
  const sb = createServiceRoleClient();
  // 100 ids a request (2026-12-16): a support team of 400+ online agents put every one in a single `.in()`, past the
  // gateway URL limit, and every new conversation was left unrouted.
  const { data, error } = await fetchAllPagedInResult<{ id: string; role: string | null; is_support_agent: boolean | null; status: string | null }>(
    [...ids],
    (k, f, t) => sb.from("profiles").select("id, role, is_support_agent, status").eq("company_id", companyId).in("id", k).order("id").range(f, t),
    { label: "careAgentsAmong" },
  );
  if (error) throw new Error(`careAgentsAmong failed — ${error.message}`);
  for (const p of (data ?? []) as Array<{ id: string; role: string | null; is_support_agent: boolean | null; status: string | null }>) {
    if (deriveCareAccess({ role: p.role, isSupportAgent: p.is_support_agent, isRemoved: p.status === "removed" }).isAgent) out.add(String(p.id));
  }
  return out;
}

/**
 * Mark a conversation unrouted (the AI answers first; the inbox shows it waiting). The write's error was ignored, so a
 * refused marker was silent; it is logged now and the routing answer stands either way (audit 2026-12-15).
 */
async function markUnrouted(sb: ReturnType<typeof createServiceRoleClient>, conversationId: string): Promise<void> {
  const { error } = await sb.from("support_conversations").update({ routing_method: "unrouted" }).eq("id", conversationId);
  if (error) console.error(`[routeNewConversation] unrouted marker not saved conversation=${conversationId}: ${error.message}`);
}

export async function routeNewConversation(args: {
  conversationId: string;
  companyId: string;
  source: string;
}): Promise<{
  assignedAgentId: string | null;
  routingMethod: "auto_least_loaded" | "unrouted";
}> {
  const sb = createServiceRoleClient();

  // 1. Find eligible online agents who handle this channel.
  // Review 2026-12-14: "online" alone is not enough. Removing a member or un-flagging an agent leaves their presence row,
  // and a closed laptop leaves it "online" — so a new conversation went to someone who would never answer, with the AI
  // switched off. Only a fresh heartbeat from someone who is still a C.A.R.E agent here counts.
  const freshSince = new Date(Date.now() - ROUTING_PRESENCE_FRESH_MS).toISOString();
  const { data: online, error: onlineErr } = await sb
    .from("care_agent_state")
    .select("agent_id, max_concurrent, channels, last_seen_at")
    .eq("company_id", args.companyId)
    .eq("status", "online")
    .gte("last_seen_at", freshSince)
    .contains("channels", [args.source]);
  // Same fallback as a failed agent check below (unrouted: the AI answers first), but logged, never silent (review 2026-12-14).
  if (onlineErr) console.error(`[routeNewConversation] presence read failed company=${args.companyId}: ${onlineErr.message}`);
  let agents: Set<string>;
  try {
    agents = await careAgentsAmong(args.companyId, (online ?? []).map((c) => String(c.agent_id)));
  } catch (e) {
    // Unknown who may take it: leave it unrouted, where the AI answers first and the inbox shows it as waiting.
    console.error(`[routeNewConversation] agent check failed: ${e instanceof Error ? e.message : String(e)}`);
    agents = new Set();
  }
  const candidates = (online ?? []).filter((c) => agents.has(String(c.agent_id)));

  if (!candidates || candidates.length === 0) {
    await markUnrouted(sb, args.conversationId);
    return { assignedAgentId: null, routingMethod: "unrouted" };
  }

  // 2. Compute current load per candidate.
  const agentIds = candidates.map(
    (c) => c.agent_id as string
  );
  // PAGED (audit 2026-08-19): the per-agent load is counted in JS from EVERY open conversation, so an unbounded
  // select truncated at 1000 → a busy tenant under-counted load and routed a NEW conversation to an agent already
  // at capacity. An unavailable read leaves the conversation UNROUTED (review 2026-12-14): routing it as if every
  // agent were 0-loaded sent a new customer to an agent already at max_concurrent with the AI switched off. Unrouted,
  // the AI answers first and the inbox shows it waiting — the same fallback as a failed agent check above.
  let openConvs: { assigned_agent_id: string | null }[] = [];
  try {
    // 100 agents a request (2026-12-16): each open conversation belongs to one agent, so the chunks never overlap.
    openConvs = await fetchAllPagedIn<{ assigned_agent_id: string | null }>(
      agentIds,
      (k, from, to) =>
        sb
          .from("support_conversations")
          .select("assigned_agent_id")
          .eq("company_id", args.companyId)
          .in("assigned_agent_id", k)
          .in("status", OPEN_CONVERSATION_STATUSES)
          .order("id", { ascending: true }).range(from, to),
      { label: "routeNewConversation load count" },
    );
  } catch (e) {
    console.error(`[routeNewConversation] load count failed, leaving unrouted: ${e instanceof Error ? e.message : String(e)}`);
    await markUnrouted(sb, args.conversationId);
    return { assignedAgentId: null, routingMethod: "unrouted" };
  }

  const loadByAgent = new Map<string, number>();
  for (const c of openConvs) {
    const id = c.assigned_agent_id as string | null;
    if (!id) continue;
    loadByAgent.set(id, (loadByAgent.get(id) ?? 0) + 1);
  }

  // 3. Filter to under-capacity, sort by (load asc, last_seen_at asc).
  const eligible = candidates
    .map((c) => ({
      agentId: c.agent_id as string,
      load: loadByAgent.get(c.agent_id as string) ?? 0,
      maxConcurrent: c.max_concurrent as number,
      lastSeenAt: c.last_seen_at as string,
    }))
    .filter((c) => c.load < c.maxConcurrent)
    .sort((a, b) => {
      if (a.load !== b.load) return a.load - b.load;
      return (a.lastSeenAt ?? "").localeCompare(b.lastSeenAt ?? "");
    });

  if (eligible.length === 0) {
    await markUnrouted(sb, args.conversationId);
    return { assignedAgentId: null, routingMethod: "unrouted" };
  }

  const winner = eligible[0]!;

  // 4. Assign. Use strictMutate so a silent RLS rejection
  // surfaces honestly (A13).
  await strictMutate(
    sb
      .from("support_conversations")
      .update({
        assigned_agent_id: winner.agentId,
        routed_at: new Date().toISOString(),
        routing_method: "auto_least_loaded",
        ai_responding: false,
        status: "in_conversation",
      })
      .eq("id", args.conversationId)
      .select("id"),
    { context: "routeNewConversation.assign" }
  );

  return {
    assignedAgentId: winner.agentId,
    routingMethod: "auto_least_loaded",
  };
}

/**
 * Agent presence — read own state.
 */
export type AgentPresence = {
  agentId: string;
  companyId: string;
  status: "online" | "away" | "offline";
  lastSeenAt: string;
  maxConcurrent: number;
  channels: string[];
  currentLoad: number;
};

export async function fetchAgentPresence(
  agentId: string
): Promise<AgentPresence | null> {
  const sb = await createServerClient();
  const { data: state, error } = await sb
    .from("care_agent_state")
    .select("*")
    .eq("agent_id", agentId)
    .maybeSingle();
  // Error-as-no-data guard: an error masked as null would read as the agent being offline / not set up. Fail closed; reserve null for an agent with genuinely no presence row.
  if (error) throw new Error(`Failed to load the agent's presence: ${error.message}`);
  if (!state) return null;

  const { count, error: loadErr } = await sb
    .from("support_conversations")
    .select("id", { count: "exact", head: true })
    .eq("assigned_agent_id", agentId)
    .in("status", OPEN_CONVERSATION_STATUSES);
  // A failed count read as 0 open conversations — an agent at capacity shown as free (review 2026-12-14).
  if (loadErr) throw new Error(`Failed to load the agent's open conversations: ${loadErr.message}`);

  return {
    agentId: state.agent_id as string,
    companyId: state.company_id as string,
    status: state.status as AgentPresence["status"],
    lastSeenAt: state.last_seen_at as string,
    maxConcurrent: state.max_concurrent as number,
    channels: (state.channels as string[]) ?? [],
    currentLoad: count ?? 0,
  };
}

/**
 * Team presence aggregate for the leader view. Per §A18 this
 * does NOT include per-agent performance metrics; it surfaces
 * presence counts (how many are online, how many are at
 * capacity) so the leader can answer "do we have coverage" —
 * not "who's slacking."
 */
export type TeamPresenceSnapshot = {
  companyId: string;
  totalAgents: number;
  onlineCount: number;
  awayCount: number;
  offlineCount: number;
  atCapacityCount: number;
  totalCurrentLoad: number;
  channelCoverage: Record<string, number>;
};

export async function fetchTeamPresence(
  companyId: string
): Promise<TeamPresenceSnapshot> {
  const sb = await createServerClient();
  const { data: states, error } = await sb
    .from("care_agent_state")
    .select("agent_id, status, max_concurrent, channels")
    .eq("company_id", companyId);
  // Error-as-no-data guard: an error would show the leader an empty team ("no one online / no coverage"). Fail closed; reserve the empty snapshot for a company with genuinely no agents.
  if (error) throw new Error(`Failed to load the team presence: ${error.message}`);

  type StateRow = {
    agent_id: string;
    status: string;
    max_concurrent: number;
    channels: string[];
  };
  const rows = (states ?? []) as StateRow[];

  let onlineCount = 0;
  let awayCount = 0;
  let offlineCount = 0;
  const channelCoverage: Record<string, number> = {};
  for (const s of rows) {
    if (s.status === "online") onlineCount += 1;
    else if (s.status === "away") awayCount += 1;
    else offlineCount += 1;
    if (s.status === "online") {
      for (const ch of s.channels ?? []) {
        channelCoverage[ch] = (channelCoverage[ch] ?? 0) + 1;
      }
    }
  }

  // Load per agent (only those with assignments).
  const agentIds = rows.map((s) => s.agent_id);
  let totalCurrentLoad = 0;
  let atCapacityCount = 0;
  if (agentIds.length > 0) {
    // Review 2026-12-14: an unchecked, unpaged read showed every agent at 0 load on an error, and undercounted past
    // 1000 open conversations. Paged by company + id, chunked by agent; a failure throws like the states read above.
    const openConvs = await fetchAllPagedIn<{ assigned_agent_id: string | null }>(
      agentIds,
      (chunk, from, to) =>
        sb
          .from("support_conversations")
          .select("assigned_agent_id")
          .eq("company_id", companyId)
          .in("assigned_agent_id", chunk)
          .in("status", OPEN_CONVERSATION_STATUSES)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "team presence open conversations" }
    );
    const loadByAgent = new Map<string, number>();
    for (const c of openConvs) {
      const id = c.assigned_agent_id as string | null;
      if (!id) continue;
      loadByAgent.set(id, (loadByAgent.get(id) ?? 0) + 1);
    }
    for (const s of rows) {
      const load = loadByAgent.get(s.agent_id) ?? 0;
      totalCurrentLoad += load;
      if (load >= s.max_concurrent) atCapacityCount += 1;
    }
  }

  return {
    companyId,
    totalAgents: rows.length,
    onlineCount,
    awayCount,
    offlineCount,
    atCapacityCount,
    totalCurrentLoad,
    channelCoverage,
  };
}

/**
 * Touch the heartbeat — called on agent activity so 'online'
 * status reflects real presence. App-managed.
 */
export async function touchAgentHeartbeat(agentId: string): Promise<void> {
  const sb = await createServerClient();
  // A refused heartbeat leaves the agent looking offline, so routing skips them. Its caller is best-effort and swallows
  // a throw, so it is logged here (audit 2026-12-15).
  const { error } = await sb
    .from("care_agent_state")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("agent_id", agentId);
  if (error) console.error(`[care] agent heartbeat not saved agent=${agentId}: ${error.message}`);
}

/**
 * Aggregate a customer's cross-conversation patterns for the §A11 "What we've noticed" panel.
 * Counts only (never verdicts); threshold-gated inside aggregateCustomerPatterns (§3.2).
 * Tenant-scoped by companyId. "resolved" uses the durable resolved_at, not mutable status (§3.5).
 *
 * A34 migration-coupling: handoff_topic (0188) may be unapplied. We try the full select; if that
 * column is missing we retry WITHOUT it so the counts (total/resolved) still work — topics just
 * stay empty until 0188 lands. Any other failure THROWS (review 2026-12-14): an empty aggregate read as
 * "we need a few more conversations with this customer" for a customer with a long history.
 */
export async function fetchCustomerPatterns(
  companyId: string,
  customerId: string
): Promise<CustomerPatterns> {
  const sb = await createServerClient();
  const { data, error } = await sb
    .from("support_conversations")
    .select("resolved_at, handoff_topic")
    .eq("company_id", companyId)
    .eq("customer_id", customerId);

  if (!error) {
    return aggregateCustomerPatterns(
      (data ?? []).map((r) => {
        const row = r as { resolved_at: string | null; handoff_topic: string | null };
        return { resolvedAt: row.resolved_at, handoffTopic: row.handoff_topic };
      })
    );
  }

  // 0188 not applied — keep the counts, drop the (missing) topic column.
  if (isMissingColumnError(error, "handoff_topic")) {
    const { data: countsOnly, error: countsError } = await sb
      .from("support_conversations")
      .select("resolved_at")
      .eq("company_id", companyId)
      .eq("customer_id", customerId);
    if (countsError) throw new Error(`customer patterns: ${countsError.message}`);
    return aggregateCustomerPatterns(
      (countsOnly ?? []).map((r) => ({
        resolvedAt: (r as { resolved_at: string | null }).resolved_at,
        handoffTopic: null,
      }))
    );
  }

  throw new Error(`customer patterns: ${error.message}`);
}

// ─────────────────────────────────────────────────────────────
// Live Monitor — anonymous visitor presence (0192).
//
// Same heartbeat-into-a-row pattern as care_agent_state above (A16/A28): the widget upserts a presence row
// on a heartbeat; the Monitor page reads rows within a freshness window. Rows are ephemeral — the read path
// purges long-stale ones so nothing accumulates. Both functions degrade gracefully if 0192 is unapplied
// (A34): the write no-ops, the read returns empty, neither throws — so the Monitor shows an honest empty
// state instead of crashing until the migration lands.
// ─────────────────────────────────────────────────────────────

/** How long since last_seen_at a visitor still counts as "present". */
export const VISITOR_PRESENCE_WINDOW_SECONDS = 30;
/** Rows older than this are opportunistically deleted on read (nothing retained long-term). */
const VISITOR_PRESENCE_PURGE_SECONDS = 10 * 60;

export interface LiveVisitor {
  visitorId: string;
  page: string | null;
  conversationId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

/** Best-effort upsert of one anonymous visitor's presence. No-ops on any error (0192 unapplied, etc.). */
export async function touchVisitorPresence(args: {
  companyId: string;
  visitorId: string;
  page: string | null;
  conversationId: string | null;
}): Promise<void> {
  try {
    // Service-role: care_visitor_presence has RLS ENABLED with NO policies by design (migration 0192 —
    // "all access is via service-role"), so the authed/anon client is denied. The anonymous widget
    // visitor has no session anyway. Tenant-correct: the row carries args.companyId. (fix 2026-07-24:
    // was createServerClient (authed) → RLS deny-all → this write silently no-op'd and the Live Monitor
    // stayed empty once 0192 applied — the code diverged from its own migration's stated contract.)
    const sb = createServiceRoleClient();
    const { error } = await sb.from("care_visitor_presence").upsert(
      {
        company_id: args.companyId,
        visitor_id: args.visitorId,
        page_path: args.page,
        conversation_id: args.conversationId,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "company_id,visitor_id" }
    );
    // supabase-js returns an error rather than throwing, so the catch below never saw a refused write: the 2026-07-24
    // empty Live Monitor was exactly this, silent. Still best-effort for the visitor, but logged (audit 2026-12-15).
    if (error) console.error(`[care] visitor presence not saved company=${args.companyId}: ${error.message}`);
  } catch {
    // Presence is best-effort ephemeral state; never surface a write failure to the visitor's widget.
  }
}

/** Present visitors for a tenant, most-recent first. Returns [] on any error (0192 unapplied, etc.). */
export async function fetchLiveVisitors(
  companyId: string,
  windowSeconds: number = VISITOR_PRESENCE_WINDOW_SECONDS
): Promise<LiveVisitor[]> {
  try {
    // Service-role (see touchVisitorPresence): the table is service-role-only by design; this read is
    // tenant-scoped IN CODE by .eq("company_id", companyId) below. Was createServerClient (authed) →
    // RLS deny-all → the monitor returned [] after 0192 applied. (fix 2026-07-24)
    const sb = createServiceRoleClient();
    // Opportunistic purge of long-stale rows so the table stays small and nothing is retained. Best-effort.
    const purgeCutoff = new Date(
      Date.now() - VISITOR_PRESENCE_PURGE_SECONDS * 1000
    ).toISOString();
    const { error: purgeErr } = await sb
      .from("care_visitor_presence")
      .delete()
      .eq("company_id", companyId)
      .lt("last_seen_at", purgeCutoff);
    if (purgeErr) console.error(`[care] stale visitor purge failed company=${companyId}: ${purgeErr.message}`);

    const windowCutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
    const { data, error } = await sb
      .from("care_visitor_presence")
      .select("visitor_id, page_path, conversation_id, first_seen_at, last_seen_at")
      .eq("company_id", companyId)
      .gte("last_seen_at", windowCutoff)
      .order("last_seen_at", { ascending: false });
    // The read's error was dropped (review 2026-12-14), so a failed read reached the caller as "no visitors" without
    // ever reaching the catch below. Throw it: the catch keeps the pending-migration case empty and rethrows the rest.
    if (error) throw error;

    return (data ?? []).map((r) => {
      const row = r as {
        visitor_id: string;
        page_path: string | null;
        conversation_id: string | null;
        first_seen_at: string;
        last_seen_at: string;
      };
      return {
        visitorId: row.visitor_id,
        page: row.page_path,
        conversationId: row.conversation_id,
        firstSeenAt: row.first_seen_at,
        lastSeenAt: row.last_seen_at,
      };
    });
  } catch (e) {
    // Return [] ONLY when the visitors table's migration (0192) is pending — the documented "feature not
    // enabled yet" state. A genuine fetch failure must stay LOUD (rethrow → the route 500s → the monitor
    // page's res.ok check keeps the prior visitors + shows an error) instead of masquerading as "no
    // visitors" (error-as-no-data). The old blanket catch→[] swallowed real errors, defeating that check.
    if (isMissingRelationError(e as PostgrestLikeError)) return [];
    throw e;
  }
}

/**
 * Agent updates their own status. Only status (and last_seen_at
 * implicitly via touch) — capacity/channels are admin-controlled.
 */
export async function setAgentStatus(args: {
  agentId: string;
  status: "online" | "away" | "offline";
}): Promise<void> {
  const sb = await createServerClient();
  await strictMutate(
    sb
      .from("care_agent_state")
      .update({
        status: args.status,
        last_seen_at: new Date().toISOString(),
      })
      .eq("agent_id", args.agentId)
      .select("agent_id"),
    { context: `setAgentStatus(${args.status})` }
  );
}

/**
 * Admin updates agent capacity + channels for an agent in their
 * company. RLS validates the admin's authority; this function
 * trusts the caller resolved that already.
 */
export async function setAgentRoutingSettings(args: {
  agentId: string;
  maxConcurrent?: number;
  channels?: string[];
}): Promise<void> {
  const sb = await createServerClient();
  const patch: Record<string, unknown> = {};
  if (typeof args.maxConcurrent === "number") {
    patch.max_concurrent = args.maxConcurrent;
  }
  if (Array.isArray(args.channels)) {
    patch.channels = args.channels;
  }
  if (Object.keys(patch).length === 0) return;
  await strictMutate(
    sb
      .from("care_agent_state")
      .update(patch)
      .eq("agent_id", args.agentId)
      .select("agent_id"),
    { context: "setAgentRoutingSettings" }
  );
}

/**
 * TeamGrowthSnapshot — the leader-aggregate view per §A6 + §A10.
 *
 * Shape mirrors AgentGrowthSnapshot fields aggregated across the
 * team. Per §A18 there is NO individual breakdown here — the
 * leader sees team-aggregate only. Per §A10 every field below
 * IS already visible to each agent on their own self-view; the
 * leader view aggregates, doesn't reveal anything individual
 * the agent doesn't already see.
 *
 * The agent self-view (src/app/dashboard/care/growth) shipped
 * before this surface per the §A10 pre-merge gate. No field
 * lives on this team view that isn't on the agent self-view.
 */
export type TeamGrowthSnapshot = {
  companyId: string;
  windowDays: number;
  // §3.4 honest-bound (2026-07-09): true when ANY of the aggregation reads hit the
  // PostgREST row cap — the company has more rows (resolutions / conversations /
  // messages) than one read returns, so every count/rate below UNDERCOUNTS.
  // Surface it so the growth readout reads "capped" not silently-wrong. Full fix
  // (per-query bound / DB aggregation) is the founder's row-bound decision, item 8.
  // Same posture as assetReadout.bounded + durabilitySweep.bounded.
  bounded: boolean;
  agentCount: number;

  // §1.6 close-the-loop — team aggregate
  resolutions: number;
  durabilityHeld: number;
  durabilityReopened: number;
  durabilityInconclusive: number;

  // §A16 Co-Pilot — team aggregate
  copilotMinor: number;
  copilotModerate: number;
  copilotMajor: number;
  copilotRewrite: number;

  // §A6 Pillar 2 — team load aggregate
  presence: {
    conversationsClaimed: number;
    repliesSent: number;
    awaitingResponse: number;
  };

  // §A11 Coach v6 — team-aggregate counts
  coachAggregate: {
    repliesGraded: number;
    acknowledgedCount: number;
    answeredCount: number;
    nextStepCount: number;
    risks: {
      unsupportedAbsolutes: number;
      fabricatedSpecifics: number;
      emptyFiller: number;
    };
  };
};

/**
 * Aggregate the team's growth snapshot across all agents in the
 * company. Per §A18 the leader sees this aggregate ONLY — no
 * per-agent breakdown, no stack-rank, no comparison.
 *
 * Implementation note: we sum at the query layer (single roundtrip
 * with company_id filters) rather than fetching each agent's
 * snapshot individually. This is also the §A18 structural
 * defense: the data layer never produces per-agent rows for the
 * leader view, so it's impossible to accidentally surface one.
 */
export async function fetchTeamGrowth(
  companyId: string
): Promise<TeamGrowthSnapshot> {
  const sb = await createServerClient();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    agents,
    resolutions,
    durability,
    edits,
    claimedConvs,
    awaitingConvs,
    agentReplies,
    coachCountsRows,
  ] = await Promise.all([
    // Pure COUNTS → server-side exact head count (audit 2026-08-14): a plain .select().length silently caps at
    // PostgREST's 1000 rows, so an active team's growth metrics under-reported past 1000/window. head:true
    // returns the true count with no rows transferred + no cap. (Same pattern already used at care.ts:224/637.)
    sb
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .or("is_support_agent.eq.true,role.in.(CEO,COO,admin)"),
    sb
      .from("support_resolutions")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .gte("created_at", since),
    fetchAllPagedResult(
      (from, to) =>
        sb
          .from("support_durability_checks")
          .select("id, outcome")
          .eq("company_id", companyId)
          .not("outcome", "is", null)
          .gte("checked_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "team growth durability" }
    ),
    fetchAllPagedResult(
      (from, to) =>
        sb
          .from("support_ai_co_pilot_edits")
          .select("id, edit_magnitude")
          .eq("company_id", companyId)
          .gte("created_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "team growth edits" }
    ),
    sb
      .from("support_conversations")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .not("assigned_agent_id", "is", null)
      .gte("created_at", since),
    sb
      .from("support_conversations")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .not("assigned_agent_id", "is", null)
      .in("status", ["open", "in_conversation"]),
    sb
      .from("support_messages")
      .select("id, support_conversations!inner(company_id)", { count: "exact", head: true })
      .eq("author_type", "agent")
      .eq("is_internal_note", false)
      .eq("support_conversations.company_id", companyId)
      .gte("created_at", since),
    fetchAllPagedResult(
      (from, to) =>
        sb
          .from("support_messages")
          .select("id, coach_counts, support_conversations!inner(company_id)")
          .eq("author_type", "agent")
          .eq("is_internal_note", false)
          .eq("support_conversations.company_id", companyId)
          .not("coach_counts", "is", null)
          .gte("created_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "team growth coach counts" }
    ),
  ]);

  // §3.4 honest-error-state (audit 2026-07-09): if ANY parallel growth read
  // failed, throw so the caller route 500s (no try/catch) and the team page's
  // existing error state fires — instead of a false low/zero growth snapshot.
  const teamGrowthReadError =
    agents.error ??
    resolutions.error ??
    durability.error ??
    edits.error ??
    claimedConvs.error ??
    awaitingConvs.error ??
    agentReplies.error ??
    coachCountsRows.error;
  if (teamGrowthReadError) {
    throw new Error(`care team-growth readout: read failed — ${teamGrowthReadError.message}`);
  }

  // §3.4 honest-bound: the pure COUNTS above are now exact server-side head-counts (no cap). The remaining
  // reads still fetch ROWS because they need the VALUES (durability outcomes, edit magnitudes, coach_counts
  // sums), so they still cap at PostgREST's ~1000 — if one hits the cap the value-derived rates undercount.
  // Flag it honestly (the full fix for those is fetchAllPaged / a server-side aggregate — a noted follow-up).
  const GROWTH_SCAN_CAP = 1000;
  const bounded = [durability, edits, coachCountsRows].some(
    (r) => (r.data?.length ?? 0) >= GROWTH_SCAN_CAP
  );
  if (bounded) {
    // eslint-disable-next-line no-console
    console.warn(
      `[fetchTeamGrowth] a VALUE read (durability / edits / coach_counts) hit the ${GROWTH_SCAN_CAP}-row cap — those value-derived rates undercount. Follow-up: fetchAllPaged / server-side aggregate for the value reads.`
    );
  }

  const durRows = (durability.data ?? []) as Array<{ outcome: string | null }>;
  const editRows = (edits.data ?? []) as Array<{
    edit_magnitude: string | null;
  }>;
  type CoachRow = {
    coach_counts: {
      positive?: {
        acknowledged?: number;
        answered?: number;
        next_step?: number;
      };
      risks?: {
        unsupported_absolutes?: number;
        fabricated_specifics?: number;
        empty_filler?: number;
      };
    } | null;
  };
  const coachRows = (coachCountsRows.data ?? []) as unknown as CoachRow[];

  let acknowledgedCount = 0;
  let answeredCount = 0;
  let nextStepCount = 0;
  let unsupportedAbsolutes = 0;
  let fabricatedSpecifics = 0;
  let emptyFiller = 0;
  for (const row of coachRows) {
    const c = row.coach_counts;
    if (!c) continue;
    acknowledgedCount += c.positive?.acknowledged ?? 0;
    answeredCount += c.positive?.answered ?? 0;
    nextStepCount += c.positive?.next_step ?? 0;
    unsupportedAbsolutes += c.risks?.unsupported_absolutes ?? 0;
    fabricatedSpecifics += c.risks?.fabricated_specifics ?? 0;
    emptyFiller += c.risks?.empty_filler ?? 0;
  }

  return {
    companyId,
    windowDays: 30,
    bounded,
    agentCount: agents.count ?? 0,
    resolutions: resolutions.count ?? 0,
    durabilityHeld: durRows.filter((r) => r.outcome === "held").length,
    durabilityReopened: durRows.filter((r) => r.outcome === "reopened").length,
    durabilityInconclusive: durRows.filter((r) => r.outcome === "inconclusive")
      .length,
    copilotMinor: editRows.filter((r) => r.edit_magnitude === "minor").length,
    copilotModerate: editRows.filter((r) => r.edit_magnitude === "moderate")
      .length,
    copilotMajor: editRows.filter((r) => r.edit_magnitude === "major").length,
    copilotRewrite: editRows.filter((r) => r.edit_magnitude === "rewrite")
      .length,
    presence: {
      conversationsClaimed: claimedConvs.count ?? 0,
      repliesSent: agentReplies.count ?? 0,
      awaitingResponse: awaitingConvs.count ?? 0,
    },
    coachAggregate: {
      repliesGraded: coachRows.length,
      acknowledgedCount,
      answeredCount,
      nextStepCount,
      risks: {
        unsupportedAbsolutes,
        fabricatedSpecifics,
        emptyFiller,
      },
    },
  };
}

// ─── Pattern detection (post-0036) ────────────────────────────

export type SupportPattern = {
  category: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  sampleConversationIds: string[];
};

/**
 * Aggregate recently-captured resolutions by category. A pattern
 * is born when 3+ resolutions share the same category in the
 * window. The §3.2 Understanding Gate for support — a recurring
 * problem can't reach the team that fixes root causes until the
 * pattern is real (3+ instances).
 *
 * Sprint 6 will replace the exact-string aggregation with
 * embeddings cluster so "refund won't process" and "couldn't
 * refund" land in the same pattern.
 */
export async function detectSupportPatterns(args: {
  windowDays?: number;
  minCount?: number;
}): Promise<SupportPattern[]> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 30;
  const minCount = args.minCount ?? 3;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await readAllRows("Failed to load resolutions for pattern detection", (from, to) =>
    sb
      .from("support_resolutions")
      .select("category, conversation_id, created_at")
      .not("category", "is", null)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)
  );
  // Error-as-no-data guard: an error would read as "no recurring problems" (the problem-surfacing gate never fires). Fail closed; reserve [] for genuinely no patterns.
  if (error) throw new Error(`Failed to load resolutions for pattern detection: ${error.message}`);

  const byCategory = new Map<
    string,
    {
      count: number;
      firstSeen: string;
      lastSeen: string;
      conversationIds: string[];
    }
  >();
  for (const r of data ?? []) {
    const cat = (r.category as string).trim();
    if (!cat) continue;
    const entry = byCategory.get(cat);
    if (entry) {
      entry.count += 1;
      entry.firstSeen = r.created_at as string;
      if (entry.conversationIds.length < 5) {
        entry.conversationIds.push(r.conversation_id as string);
      }
    } else {
      byCategory.set(cat, {
        count: 1,
        firstSeen: r.created_at as string,
        lastSeen: r.created_at as string,
        conversationIds: [r.conversation_id as string],
      });
    }
  }

  const patterns: SupportPattern[] = [];
  for (const [category, e] of byCategory) {
    if (e.count >= minCount) {
      patterns.push({
        category,
        count: e.count,
        firstSeen: e.firstSeen,
        lastSeen: e.lastSeen,
        sampleConversationIds: e.conversationIds,
      });
    }
  }
  patterns.sort((a, b) => b.count - a.count);
  return patterns;
}

/**
 * Coach v6 risk patterns — team-level only per §A18.
 *
 * Scans support_messages.coach_counts for the company in the
 * window. When a specific risk category (unsupported_absolutes,
 * fabricated_specifics, empty_filler) accumulates above the §3.2
 * Understanding Gate threshold, it surfaces as a team pattern.
 *
 * §A18 STRUCTURAL: this function intentionally NEVER groups by
 * agent. The aggregate is across the team's messages. A leader
 * cannot accidentally see a per-agent breakdown from this code
 * path because the data layer never produces one. Same
 * structural defense the team-aggregate growth view uses.
 *
 * §A11: the surfaced pattern is a COUNT — "12 unsupported
 * absolutes accumulated this week" — never a verdict. The team
 * decides whether the pattern is fair (sometimes the product
 * context simply lacks the grounding the team needs; the fix
 * is upstream of the agent).
 *
 * sampleConversationIds for each risk category come from the
 * conversations where the risk was actually counted, so the
 * pattern row can drill into the §3.1 events that support it
 * (§A14 multi-state render verification: the user can verify
 * the pattern is real, not trust the System's read).
 */
export type CoachRiskPattern = {
  riskCategory: "unsupported_absolutes" | "fabricated_specifics" | "empty_filler";
  totalInstances: number;
  repliesScanned: number;
  windowDays: number;
  firstSeen: string;
  lastSeen: string;
  sampleConversationIds: string[];
};

export async function detectCoachRiskPatterns(args: {
  companyId: string;
  windowDays?: number;
  minInstances?: number;
}): Promise<CoachRiskPattern[]> {
  const sb = await createServerClient();
  const windowDays = args.windowDays ?? 30;
  // §3.2 + §A4 — 5 is the initial threshold. The §4 readout in
  // Phase 7 should refine this. Per A4 we surface the uncertainty
  // rather than pre-deciding it's the right number.
  const minInstances = args.minInstances ?? 5;
  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000
  ).toISOString();

  // Pull all v6-graded agent replies in the window for this
  // company. The query joins through support_conversations so
  // we can scope by company_id (support_messages itself doesn't
  // have a company_id column).
  const { data: rows, error } = await readAllRows("Failed to load messages for coach-risk detection", (from, to) =>
    sb
    .from("support_messages")
    .select(
      "conversation_id, coach_counts, created_at, support_conversations!inner(company_id)"
    )
    .eq("author_type", "agent")
    .eq("is_internal_note", false)
    .eq("support_conversations.company_id", args.companyId)
    .not("coach_counts", "is", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to)
  );
  // Error-as-no-data guard: an error would read as "no coach-risk patterns" (a false clean bill). Fail closed;
  // reserve [] for genuinely no risk patterns.
  if (error) throw new Error(`Failed to load messages for coach-risk detection: ${error.message}`);

  type Row = {
    conversation_id: string;
    coach_counts: {
      risks?: {
        unsupported_absolutes?: number;
        fabricated_specifics?: number;
        empty_filler?: number;
      };
    } | null;
    created_at: string;
  };
  const messageRows = (rows ?? []) as unknown as Row[];

  type Acc = {
    totalInstances: number;
    firstSeen: string;
    lastSeen: string;
    conversationIds: string[];
  };
  const initAcc = (createdAt: string): Acc => ({
    totalInstances: 0,
    firstSeen: createdAt,
    lastSeen: createdAt,
    conversationIds: [],
  });
  const buckets: Record<CoachRiskPattern["riskCategory"], Acc> = {
    unsupported_absolutes: initAcc(""),
    fabricated_specifics: initAcc(""),
    empty_filler: initAcc(""),
  };

  for (const row of messageRows) {
    const r = row.coach_counts?.risks;
    if (!r) continue;
    const consider = (
      key: CoachRiskPattern["riskCategory"],
      val: number | undefined
    ) => {
      if (!val || val <= 0) return;
      const b = buckets[key];
      b.totalInstances += val;
      if (!b.firstSeen || row.created_at < b.firstSeen) {
        b.firstSeen = row.created_at;
      }
      if (!b.lastSeen || row.created_at > b.lastSeen) {
        b.lastSeen = row.created_at;
      }
      if (
        b.conversationIds.length < 5 &&
        !b.conversationIds.includes(row.conversation_id)
      ) {
        b.conversationIds.push(row.conversation_id);
      }
    };
    consider("unsupported_absolutes", r.unsupported_absolutes);
    consider("fabricated_specifics", r.fabricated_specifics);
    consider("empty_filler", r.empty_filler);
  }

  const out: CoachRiskPattern[] = [];
  for (const key of [
    "unsupported_absolutes",
    "fabricated_specifics",
    "empty_filler",
  ] as const) {
    const b = buckets[key];
    if (b.totalInstances >= minInstances) {
      out.push({
        riskCategory: key,
        totalInstances: b.totalInstances,
        repliesScanned: messageRows.length,
        windowDays,
        firstSeen: b.firstSeen,
        lastSeen: b.lastSeen,
        sampleConversationIds: b.conversationIds,
      });
    }
  }
  out.sort((a, b) => b.totalInstances - a.totalInstances);
  return out;
}

export async function fetchAgentGrowth(
  agentId: string
): Promise<AgentGrowthSnapshot> {
  const sb = await createServerClient();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    resolutions,
    durability,
    edits,
    claimedConvs,
    awaitingConvs,
    agentReplies,
    coachCountsRows,
  ] = await Promise.all([
    // Pure COUNTS → exact server-side head count (audit 2026-08-14): a plain .select().length caps at
    // PostgREST's 1000, under-reporting an active agent's growth past 1000/window. head:true = true count,
    // no cap, no rows transferred.
    sb
      .from("support_resolutions")
      .select("id", { count: "exact", head: true })
      .eq("captured_by", agentId)
      .gte("created_at", since),
    fetchAllPagedResult(
      (from, to) =>
        sb
          .from("support_durability_checks")
          .select("id, outcome, support_resolutions!inner(captured_by)")
          .eq("support_resolutions.captured_by", agentId)
          .not("outcome", "is", null)
          .gte("checked_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "agent growth durability" }
    ),
    fetchAllPagedResult(
      (from, to) =>
        sb
          .from("support_ai_co_pilot_edits")
          .select("id, edit_magnitude")
          .eq("agent_id", agentId)
          .gte("created_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "agent growth edits" }
    ),
    // §A6 Pillar 2 — conversations the agent claimed in the
    // window. Includes already-resolved and still-open.
    sb
      .from("support_conversations")
      .select("id", { count: "exact", head: true })
      .eq("assigned_agent_id", agentId)
      .gte("created_at", since),
    // §A6 Pillar 2 — current load — conversations claimed by
    // the agent that are not yet closed/resolved. Open and
    // in_conversation count; awaiting_customer means the ball
    // is with the customer, not the agent.
    sb
      .from("support_conversations")
      .select("id", { count: "exact", head: true })
      .eq("assigned_agent_id", agentId)
      .in("status", ["open", "in_conversation"]),
    // §A6 — public replies sent by this agent in the window.
    sb
      .from("support_messages")
      .select("id", { count: "exact", head: true })
      .eq("author_id", agentId)
      .eq("author_type", "agent")
      .eq("is_internal_note", false)
      .gte("created_at", since),
    // §A11 — Coach v6 count aggregates over the window. Only
    // messages graded under v6 (coach_counts not null) are
    // counted; v5-graded messages are excluded so the aggregate
    // is honest about which rubric produced it.
    fetchAllPagedResult(
      (from, to) =>
        sb
          .from("support_messages")
          .select("id, coach_counts, created_at")
          .eq("author_id", agentId)
          .eq("author_type", "agent")
          .eq("is_internal_note", false)
          .not("coach_counts", "is", null)
          .gte("created_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "agent growth coach counts" }
    ),
  ]);

  // §3.4 honest-error-state (audit 2026-07-09): if ANY parallel growth read
  // failed, throw so the caller route 500s (no try/catch) and the growth page's
  // existing error state fires — instead of a false low/zero growth snapshot.
  const agentGrowthReadError =
    resolutions.error ??
    durability.error ??
    edits.error ??
    claimedConvs.error ??
    awaitingConvs.error ??
    agentReplies.error ??
    coachCountsRows.error;
  if (agentGrowthReadError) {
    throw new Error(`care agent-growth readout: read failed — ${agentGrowthReadError.message}`);
  }

  const durRows = (durability.data ?? []) as Array<{ outcome: string | null }>;
  const editRows = (edits.data ?? []) as Array<{
    edit_magnitude: string | null;
  }>;

  // §A11 — accumulate Coach v6 counts honestly. Each graded
  // reply contributes its positive presences (0 or 1 per
  // category) and risk counts. The aggregate is the SUM, not an
  // average — the agent reads "acknowledged in N of M replies"
  // not "acknowledgment score: X%" per A18.
  type CoachRow = {
    coach_counts: {
      positive?: {
        acknowledged?: number;
        answered?: number;
        next_step?: number;
      };
      risks?: {
        unsupported_absolutes?: number;
        fabricated_specifics?: number;
        empty_filler?: number;
      };
    } | null;
    created_at: string;
  };
  const coachRows = (coachCountsRows.data ?? []) as CoachRow[];
  const repliesGraded = coachRows.length;
  let acknowledgedCount = 0;
  let answeredCount = 0;
  let nextStepCount = 0;
  let unsupportedAbsolutes = 0;
  let fabricatedSpecifics = 0;
  let emptyFiller = 0;
  for (const row of coachRows) {
    const c = row.coach_counts;
    if (!c) continue;
    acknowledgedCount += c.positive?.acknowledged ?? 0;
    answeredCount += c.positive?.answered ?? 0;
    nextStepCount += c.positive?.next_step ?? 0;
    unsupportedAbsolutes += c.risks?.unsupported_absolutes ?? 0;
    fabricatedSpecifics += c.risks?.fabricated_specifics ?? 0;
    emptyFiller += c.risks?.empty_filler ?? 0;
  }

  // §A10 parity — 4-week Care Quality trajectory (same weekly-bucket method the manager roster uses in
  // careCoachAssessment.ts). Oldest→newest; null for a week with no graded replies.
  const TRAJ_WEEKS = 4;
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const weekBuckets = Array.from({ length: TRAJ_WEEKS }, () => ({
    g: 0,
    ack: 0,
    ans: 0,
    nxt: 0,
    risk: 0,
  }));
  for (const row of coachRows) {
    const c = row.coach_counts;
    if (!c) continue;
    const age = nowMs - new Date(row.created_at).getTime();
    const wi = Math.min(TRAJ_WEEKS - 1, Math.max(0, Math.floor(age / WEEK_MS)));
    const b = weekBuckets[wi]!;
    b.g += 1;
    b.ack += c.positive?.acknowledged ?? 0;
    b.ans += c.positive?.answered ?? 0;
    b.nxt += c.positive?.next_step ?? 0;
    b.risk +=
      (c.risks?.unsupported_absolutes ?? 0) +
      (c.risks?.fabricated_specifics ?? 0) +
      (c.risks?.empty_filler ?? 0);
  }
  const trajectory: Array<number | null> = [];
  for (let i = TRAJ_WEEKS - 1; i >= 0; i--) {
    const b = weekBuckets[i]!;
    trajectory.push(
      b.g > 0
        ? careQualityScore({
            repliesGraded: b.g,
            acknowledgedCount: b.ack,
            answeredCount: b.ans,
            nextStepCount: b.nxt,
            // careQualityScore only sums the three risk fields, so lumping the total into one is equivalent.
            risks: { unsupportedAbsolutes: b.risk, fabricatedSpecifics: 0, emptyFiller: 0 },
          })
        : null
    );
  }

  return {
    agentId,
    windowDays: 30,
    resolutions: resolutions.count ?? 0,
    durabilityHeld: durRows.filter((r) => r.outcome === "held").length,
    durabilityReopened: durRows.filter((r) => r.outcome === "reopened").length,
    durabilityInconclusive: durRows.filter(
      (r) => r.outcome === "inconclusive"
    ).length,
    copilotMinor: editRows.filter((r) => r.edit_magnitude === "minor").length,
    copilotModerate: editRows.filter(
      (r) => r.edit_magnitude === "moderate"
    ).length,
    copilotMajor: editRows.filter((r) => r.edit_magnitude === "major").length,
    copilotRewrite: editRows.filter(
      (r) => r.edit_magnitude === "rewrite"
    ).length,
    presence: {
      conversationsClaimed: claimedConvs.count ?? 0,
      repliesSent: agentReplies.count ?? 0,
      awaitingResponse: awaitingConvs.count ?? 0,
    },
    coachAggregate: {
      repliesGraded,
      acknowledgedCount,
      answeredCount,
      nextStepCount,
      risks: {
        unsupportedAbsolutes,
        fabricatedSpecifics,
        emptyFiller,
      },
    },
    trajectory,
  };
}
