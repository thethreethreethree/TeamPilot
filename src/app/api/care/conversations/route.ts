import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import {
  countCareConversationsThisMonth,
  createCareConversation,
  findCareConversationByStartRequest,
  routeNewConversation,
} from "@/lib/data/care";
import {
  getCareTenantConfigByCompanyId,
  logCareQuotaExceeded,
  resolveCareTenant,
  resolveCareTenantByEmbedToken,
} from "@/lib/care/config";
import { WIDGET_HOST_HEADER, widgetCallerOrigin } from "@/lib/care/widgetCaller";

/**
 * POST /api/care/conversations
 *
 * Customer-side endpoint — no auth required. Creates a new support
 * conversation and returns the conversation id + session_token. The
 * widget stores the session_token in localStorage and uses it for
 * every subsequent request as its bearer.
 *
 * Tenant resolution: if the caller supplies an `embedToken` (the embedded white-label widget does —
 * see CareEmbeddedWidget.ensureSession), it's resolved through resolveCareTenantByEmbedToken
 * (validates active + allowed_origins, logs the load event) so the conversation is created under the
 * CUSTOMER's tenant. With no token (the ELOSTATE-hosted widget), it falls back to the default tenant.
 * (Verified 2026-07-24: the earlier "Sprint 3 will accept an embed token" note was stale — it's built.)
 *
 * Rate-limited (10/min/IP) since this is a public unauthenticated
 * endpoint. Real-world traffic should be well under this; the limit
 * is anti-abuse not anti-customer.
 */

const Body = z.object({
  subject: z.string().max(400).optional(),
  embedToken: z.string().max(200).optional(),
  // The widget's id for this start attempt, sent again after a lost answer, so the retry finds the conversation the
  // first attempt made instead of leaving it empty and making another (0592).
  requestId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
});

export async function POST(req: NextRequest) {
  try {
  const limited = rateLimit(req, {
    id: "care-conversations-create",
    windowMs: 60_000,
    max: 10,
  });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const origin = req.headers.get("origin");
  const userAgent = req.headers.get("user-agent");

  let tenantId: string;
  let configOrigin = origin;
  // If the caller supplied an embed token, resolve through the
  // tenant registry — validate active + allowed_origins, log the
  // load event, reject if anything doesn't line up. Otherwise
  // fall back to the default (ELOSTATE itself).
  if (body.embedToken) {
    // The embedded widget calls from our own page; the site judged is the one embedding it (widgetCaller.ts).
    const widgetOrigin = widgetCallerOrigin({
      origin,
      referer: req.headers.get("referer"),
      host: req.headers.get(WIDGET_HOST_HEADER),
      ownOrigin: req.nextUrl.origin,
    });
    const resolution = await resolveCareTenantByEmbedToken({
      embedToken: body.embedToken,
      origin: widgetOrigin,
      userAgent,
    });
    if (!resolution.ok) {
      const status =
        resolution.reason === "origin_rejected"
          ? 403
          : resolution.reason === "tenant_inactive"
            ? 410
            : resolution.reason === "quota_exceeded"
              ? 429
              : 404;
      return NextResponse.json(
        {
          error:
            resolution.reason === "origin_rejected"
              ? "This origin is not authorized for this embed token."
              : resolution.reason === "tenant_inactive"
                ? "This C.A.R.E tenant is paused."
                : resolution.reason === "quota_exceeded"
                  ? "Conversation quota reached for this tenant."
                  : "Unknown embed token.",
        },
        { status }
      );
    }
    tenantId = resolution.companyId;
    configOrigin = widgetOrigin;
  } else {
    tenantId = resolveCareTenant({ origin: origin ?? undefined });
  }

  // A retry after a lost answer: the conversation that attempt made, already counted and routed, is the answer (0592).
  if (body.requestId) {
    const made = await findCareConversationByStartRequest(tenantId, body.requestId);
    if (made === "failed") {
      return NextResponse.json({ error: "Couldn't start a conversation. Please try again." }, { status: 503 });
    }
    if (made) {
      return NextResponse.json({ conversationId: made.id, sessionToken: made.sessionToken, origin: configOrigin });
    }
  }

  // Monthly conversation quota — enforced for embed-token traffic
  // (the white-label SaaS case). Internal-tenant traffic (no embed
  // token, dashboard's own widget) bypasses; the operator of the
  // ELOSTATE tenant is the same person paying for it, so capping
  // them at the schema default makes no sense.
  //
  // Quota = 0 means "unlimited" (escape hatch for unlimited plans).
  // Calendar-month UTC counting; bucket resets on the 1st. Over-
  // quota is logged to care_widget_load_events so the admin sees
  // the ceiling-hit moment, not just the angry customer email.
  const tenantConfig = body.embedToken
    ? await getCareTenantConfigByCompanyId(tenantId)
    : null;
  if (tenantConfig && tenantConfig.monthlyConversationQuota > 0) {
    const used = await countCareConversationsThisMonth(tenantId);
    if (used >= tenantConfig.monthlyConversationQuota) {
      await logCareQuotaExceeded({
        companyId: tenantId,
        embedToken: body.embedToken ?? null,
        origin,
        userAgent,
      });
      return NextResponse.json(
        {
          error:
            "Monthly conversation quota reached. Please contact the site owner.",
          reason: "quota_exceeded",
        },
        { status: 429 }
      );
    }
  }

  const conversationSource: "web_widget" | "embedded_widget" = body.embedToken
    ? "embedded_widget"
    : "web_widget";
  const conversation = await createCareConversation({
    companyId: tenantId,
    source: conversationSource,
    subject: body.subject,
    startRequestId: body.requestId,
  });
  if (!conversation) {
    return NextResponse.json(
      { error: "Couldn't open a conversation. Please try again." },
      { status: 500 }
    );
  }

  // Phase 5 routing — try to assign an online agent for this
  // channel. If we route successfully, ai_responding flips off
  // (the agent takes the conversation); otherwise the AI handles
  // first-response and the conversation waits in the unassigned
  // queue. Best-effort: routing failures don't break the create.
  // after() so routing survives the post-response serverless freeze — a bare void
  // would leave the new conversation unrouted (stuck unassigned) in production.
  // A start that raced another with the same id answers with that one, which routes itself.
  if (!conversation.replayed) after(() =>
    routeNewConversation({
      conversationId: conversation.id,
      companyId: tenantId,
      source: conversationSource,
    }).catch(() => {
      /* routing best-effort */
    })
  );

  return NextResponse.json({
    conversationId: conversation.id,
    sessionToken: conversation.sessionToken,
    // Echo origin so the client can verify what we recorded
    origin: configOrigin,
  });
  } catch (err) {
    const message =
      err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    // eslint-disable-next-line no-console
    console.error(`[care.conversations.create] 500 uncaught: ${message}`, err);
    // `message` stays in the server log above, NOT the response — same CWE-209 reasoning as the messages
    // route: a public/unauthenticated endpoint must not hand a raw exception to the client. Audit 2026-07-27.
    return NextResponse.json(
      { error: "Couldn't open a conversation." },
      { status: 500 }
    );
  }
}
