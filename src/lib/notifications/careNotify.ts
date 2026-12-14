import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "./sender";
import { ADMIN_ROLES } from "@/lib/roles";

/**
 * C.A.R.E push (queue #2): notify the ASSIGNED agent when a customer
 * message lands on their conversation, so they don't miss a reply
 * while the dashboard is closed.
 *
 * Scope (founder decision 2026-06-27): assigned agent on a reply only.
 * Unassigned conversations get NO push (the inbox surfaces them); this
 * function returns early when there is no assigned agent.
 *
 * Reuses the existing push core `sendPushToUsers` (§A21 — Team Chat
 * already pushes through it; C.A.R.E uses the same sender, not a
 * parallel mechanism). Delivery still requires the VAPID_* env keys to
 * be configured; without them `sendPushToUsers` no-ops gracefully.
 *
 * Non-blocking by contract: any failure is swallowed so a push problem
 * can never break customer-message handling. Call it fire-and-forget
 * (`void notifyAssignedAgentOfCustomerMessage(...)`).
 */
export async function notifyAssignedAgentOfCustomerMessage(args: {
  conversationId: string;
  body: string;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: conv, error: convErr } = await admin
      .from("support_conversations")
      .select("assigned_agent_id, customer_id")
      .eq("id", args.conversationId)
      .maybeSingle();
    // A failed read is not "unassigned" (review 2026-12-14): still non-blocking, but no longer silent.
    if (convErr) {
      // eslint-disable-next-line no-console
      console.error(`[careNotify] conversation read failed conv=${args.conversationId}: ${convErr.message}`);
      return;
    }

    const agentId = conv?.assigned_agent_id as string | null | undefined;
    if (!agentId) return; // unassigned → no push, per the chosen scope.

    // Respect the agent's per-user preference (settings pillar 3). A34-guarded: if the column is absent
    // (migration 0204 not applied) the select errors and we fall through to SEND — i.e. today's behavior —
    // so nothing changes before apply. Only an EXPLICIT false opts out.
    {
      const { data: pref, error: prefErr } = await admin
        .from("profiles")
        .select("care_notify_customer_reply")
        .eq("id", agentId)
        .maybeSingle();
      if (!prefErr && pref && (pref.care_notify_customer_reply as boolean | null) === false) {
        return; // agent opted out of customer-reply pushes.
      }
    }

    // Best-effort customer name for the title; generic if unavailable.
    let customerName = "A customer";
    const customerId = conv?.customer_id as string | null | undefined;
    if (customerId) {
      const { data: cust } = await admin
        .from("support_customers")
        .select("name")
        .eq("id", customerId)
        .maybeSingle();
      const n = (cust?.name as string | null | undefined)?.trim();
      if (n) customerName = n;
    }

    const preview = args.body.replace(/\s+/g, " ").trim().slice(0, 110);

    await sendPushToUsers({
      userIds: [agentId],
      payload: {
        title: `${customerName} replied`,
        body: preview || "New message in a conversation you're handling.",
        url: `/dashboard/care/conversations/${args.conversationId}`,
        // Collapse repeated messages in the same conversation into one
        // notification per device (same tag → replaces, not stacks).
        tag: `care-conversation:${args.conversationId}`,
      },
    });
  } catch (err) {
    // Never let a push failure break message handling — but DON'T drop
    // it silently. A silent catch here is a debugging black hole if push
    // ever stops working (the same principle sw-team-chat.js states for
    // the push handler, and sender.ts follows on send failures). Audit
    // F2, 2026-06-27.
    // eslint-disable-next-line no-console
    console.warn(
      `[careNotify] push notify failed conversationId=${args.conversationId}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/**
 * Push the company's managers when the AI hands a conversation to a human and no agent is assigned
 * (founder decision 2026-12-10: "Alert managers"). The customer has just been told a teammate will reply;
 * before this, an unassigned handoff reached no one until someone happened to open the inbox
 * (4 such widget chats were waiting in production on 2026-12-10, the latest from 2026-12-07).
 *
 * Managers = active members with an ADMIN_ROLES role (the isAdminRole set). The existing per-user switch
 * `care_notify_customer_reply` turns this off too: only an explicit false opts out, as above.
 * Assigned conversations are skipped: the assigned agent owns them. Never throws (same contract as above);
 * call it inside after() so the instance stays alive until it settles.
 */
export async function notifyManagersOfHandoff(args: { conversationId: string }): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: conv, error: convErr } = await admin
      .from("support_conversations")
      .select("company_id, assigned_agent_id, customer_id")
      .eq("id", args.conversationId)
      .maybeSingle();
    if (convErr) throw new Error(`conversation read: ${convErr.message}`);
    if (!conv?.company_id || conv.assigned_agent_id) return;

    const { data: managers, error: mErr } = await admin
      .from("profiles")
      .select("id, care_notify_customer_reply")
      .eq("company_id", conv.company_id as string)
      .eq("status", "active")
      .in("role", [...ADMIN_ROLES])
      .order("id", { ascending: true });
    if (mErr) throw new Error(`managers read: ${mErr.message}`);
    const userIds = (managers ?? [])
      .filter((m) => (m.care_notify_customer_reply as boolean | null) !== false)
      .map((m) => m.id as string);
    if (userIds.length === 0) return;

    let customerName = "A customer";
    const customerId = conv.customer_id as string | null | undefined;
    if (customerId) {
      const { data: cust } = await admin.from("support_customers").select("name").eq("id", customerId).maybeSingle();
      const n = (cust?.name as string | null | undefined)?.trim();
      if (n) customerName = n;
    }

    await sendPushToUsers({
      userIds,
      payload: {
        title: `${customerName} is waiting for a teammate`,
        body: "The AI handed this conversation to your team. No one is assigned yet.",
        url: `/dashboard/care/conversations/${args.conversationId}`,
        tag: `care-conversation:${args.conversationId}`,
      },
    });
  } catch (err) {
    console.warn(
      `[careNotify] handoff notify failed conversationId=${args.conversationId}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
