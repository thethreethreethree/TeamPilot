import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import {
  bulkSetConversationStatus,
  bulkAssignConversations,
  careAgentsAmong,
  type SupportConversation,
} from "@/lib/data/care";
import { requireCareAgent } from "@/lib/api/careAgentAuth";

/**
 * POST /api/care/agent/conversations/bulk
 *
 * Bulk operations on conversations. Mirrors the action-
 * discriminator pattern of PATCH /[id] — same action vocabulary
 * (status / assign), just applied to N ids at once.
 *
 * Actions
 * ───────
 *   - status: set status on all ids
 *     body: { action: "status", ids: string[], status: "open" | ... | "closed" }
 *   - assign: set assigned_agent_id on all ids
 *     body: { action: "assign", ids: string[], targetAgentId: string | null }
 *
 * Permission gates (same matrix as single-action)
 * ───────────────────────────────────────────────
 *   - assign: admin can target any; non-admin filtered to own +
 *     unclaimed before the bulk update. Disallowed ids are
 *     silently dropped (NOT 403'd whole-request — partial bulk
 *     ops are honest by the response.affectedCount).
 *   - status: any agent can change status on any visible
 *     conversation (mirrors single-action setStatus).
 *
 * Response
 * ────────
 * { ok: true, affectedCount: number } where affectedCount is
 * how many rows were actually updated. Less than ids.length
 * means RLS or permission filtering silently dropped some — the
 * client surfaces the difference per AMD-006 layer 3 (composition
 * honesty: don't claim more than you delivered).
 */

const BulkBody = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("status"),
    ids: z.array(z.string().uuid()).min(1).max(200),
    status: z.enum([
      "open",
      "in_conversation",
      "awaiting_customer",
      "resolved",
      "closed",
    ]),
  }),
  z.object({
    action: z.literal("assign"),
    ids: z.array(z.string().uuid()).min(1).max(200),
    targetAgentId: z.string().uuid().nullable(),
  }),
]);

// Local requireAgent replaced by shared requireCareAgent helper.

export async function POST(req: NextRequest) {
  const auth = await requireCareAgent();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const body = await readBody(req, BulkBody);
  if (body instanceof NextResponse) return body;

  // §3.4 (audit 2026-07-09): the bulk data fns now THROW on a DB error instead of
  // returning a silent 0 that this route reported as { ok:true, affectedCount:0 }
  // (success-on-failure). Catch it here for a structured 500 so the UI shows a real
  // "couldn't archive/assign" instead of a misleading "0 affected".
  try {
    if (body.action === "status") {
      const affectedCount = await bulkSetConversationStatus({
        ids: body.ids,
        status: body.status as SupportConversation["status"],
      });
      return NextResponse.json({ ok: true, affectedCount });
    }

    // assign — to a C.A.R.E agent of this company only (review 2026-12-14; see the single-conversation route).
    if (body.targetAgentId) {
      if (!auth.companyId || !(await careAgentsAmong(auth.companyId, [body.targetAgentId])).has(body.targetAgentId)) {
        return NextResponse.json({ error: "That person isn't a support agent on your team." }, { status: 400 });
      }
    }
    let ids = body.ids;
    if (!auth.isAdmin) {
      // Non-admin: filter to only conversations the caller is
      // permitted to reassign. Same matrix as the single-action
      // route — own + unclaimed only. Disallowed ids are silently
      // dropped from the bulk update (the client gets affectedCount
      // back and can show "3 of 5 assigned" if relevant).
      const { data: allowed, error: allowedErr } = await auth.sb
        .from("support_conversations")
        .select("id")
        .in("id", body.ids)
        .or(`assigned_agent_id.is.null,assigned_agent_id.eq.${auth.agentId}`);
      // A failed read is not an empty list (review 2026-12-14): it showed real records as none.
      if (allowedErr) throw new Error(`[care/agent/conversations/bulk] read failed: ${allowedErr.message}`);
      ids = (allowed ?? []).map((r) => r.id as string);
    }
    const affectedCount = await bulkAssignConversations({
      ids,
      targetAgentId: body.targetAgentId,
      ...(auth.isAdmin ? {} : { onlyUnassignedOrHeldBy: auth.agentId }),
    });
    return NextResponse.json({
      ok: true,
      affectedCount,
      requestedCount: body.ids.length,
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(
      `[care.bulk] ${body.action} failed:`,
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Bulk action failed. No changes may have been applied — please retry." },
      { status: 500 }
    );
  }
}
