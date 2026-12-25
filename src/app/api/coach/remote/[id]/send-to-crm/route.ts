import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { webhooksConfigured } from "@/lib/coach/remote/webhooks";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/remote/:id/send-to-crm — "Send to CRM" on a call's Highlights (2026-11-24, migration 0330; General
 * Sales Interface PDF "API integration (SalesForce/whatever platform the company uses)"; founder picker "Company
 * webhook"). Whoever can open the call (getSession through the caller's client: the rep, or a manager in the tree)
 * queues a call.to_crm delivery to each of the company's webhook endpoints that take that event. The queue holds only
 * the call's id; the send job assembles the brief, next steps, follow-up and prospect at send time (crmExport.ts).
 *   → { queued: N } · 409 when the company has no endpoint for it (an admin adds one in Protection → Webhooks).
 */
/**
 * GET /api/coach/remote/:id/send-to-crm?requestId=… — how many CRM deliveries one press queued, read-only. Each press
 * sends a fresh requestId that the POST stores in the delivery, so after a press with no answer the panel asks for that
 * press alone: a colleague's send of the same call is not counted as this one (cross-exam round 35), and a POST still
 * running is "not there yet", never "not sent" (A21, as the notes and comments read back).
 *   → { deliveries: N } · 400 without a requestId. The same checks as POST decide who may ask.
 */
// A press's id: the client's crypto.randomUUID, or its fallback of letters, digits and dashes.
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "send-to-crm-read", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const requestId = new URL(req.url).searchParams.get("requestId") ?? "";
  if (!REQUEST_ID.test(requestId)) return NextResponse.json({ error: "Which press to check is missing." }, { status: 400 });
  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session || session.companyId !== ctx.companyId) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const { count, error } = await createAdminClient()
    .from("webhook_deliveries")
    .select("id", { count: "exact", head: true })
    .eq("company_id", ctx.companyId)
    .eq("event", "call.to_crm")
    .eq("payload->>sessionId", id)
    .eq("payload->>requestId", requestId);
  if (error) {
    console.error(`[send-to-crm] delivery count failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't read whether it was sent." }, { status: 500 });
  }
  return NextResponse.json({ deliveries: count ?? 0 });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "send-to-crm", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session || session.companyId !== ctx.companyId) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  if (!isRemoteContext(session.context) || !isSalesCall(session.sessionKind)) return NextResponse.json({ error: "Only a phone or video sales call can be sent to the CRM." }, { status: 409 });
  if (session.status === "active") return NextResponse.json({ error: "This call is still live. Send it once it has ended." }, { status: 409 });

  // §1.5.3 fail loud: without the signing secret a queued delivery would never leave, while the rep read "Sent to
  // your CRM". Refused here, in plain words, and nothing is queued.
  if (!webhooksConfigured()) {
    return NextResponse.json(
      { error: "Sending to a CRM isn't switched on for ELOSTATE yet — a setup step on our side. Nothing was sent; copy the follow-up for now." },
      { status: 503 },
    );
  }

  // The press's id rides in the queued delivery so GET can find this press alone (cross-exam round 35). The send job
  // rebuilds the outgoing body from the call, so it never reaches the CRM.
  const body = (await readJsonObject(req).catch(() => null)) as { requestId?: unknown } | null;
  const requestId = typeof body?.requestId === "string" && REQUEST_ID.test(body.requestId) ? body.requestId : null;
  const admin = createAdminClient();
  const { data: queued, error } = await admin.rpc("rss_webhook_enqueue", {
    p_company: ctx.companyId,
    p_event: "call.to_crm",
    p_payload: { sessionId: id, sentBy: ctx.userId, ...(requestId ? { requestId } : {}) },
  });
  if (error) {
    console.error(`[send-to-crm] enqueue failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't send it. Try again." }, { status: 500 });
  }
  const n = Number(queued) || 0;
  if (n === 0) return NextResponse.json({ error: "Your company hasn't connected a CRM yet. An admin adds one in Remote Sales → Protection → Webhooks (choose \"A call is sent to your CRM\")." }, { status: 409 });
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "session.export", objectType: "coaching_session", objectId: id, meta: { to: "crm", endpoints: n } });
  return NextResponse.json({ queued: n });
}
