import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveCareTenantByEmbedToken } from "@/lib/care/config";
import { WIDGET_HOST_HEADER, widgetCallerOrigin } from "@/lib/care/widgetCaller";
import { getCareConversationByToken, touchVisitorPresence } from "@/lib/data/care";

/**
 * POST /api/care/widget/presence
 *
 * Public, embed-token-authenticated (same resolver + origin check as
 * /api/care/widget/bootstrap). Called by the widget as an anonymous
 * heartbeat while it's mounted, so the tenant's Live Monitor can show
 * "who's on the site and what they're looking at."
 *
 * Anonymous by design (founder decision 2026-07-24): visitorId is a
 * random per-session id the widget generates — NOT a user id, NOT PII.
 * The write is best-effort (touchVisitorPresence swallows failures) so a
 * presence hiccup never degrades the actual chat.
 */
const Body = z.object({
  token: z.string().min(1).max(64),
  visitorId: z.string().min(1).max(64),
  page: z.string().max(512).nullish(),
  conversationId: z.string().uuid().nullish(),
});

export async function POST(req: NextRequest) {
  // Audit A1 (2026-07-24): every sibling public widget route (conversations-create, messages,
  // handoff) rate-limits; presence must too. Generous max because presence is a legitimate
  // heartbeat (~3/min per visitor) and many real visitors can share one NAT IP — this bounds a
  // flood (rotating visitorId) without blocking normal traffic. Matches the sibling pattern.
  const limited = rateLimit(req, {
    id: "care-widget-presence",
    windowMs: 60_000,
    max: 120,
  });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const origin = widgetCallerOrigin({
    origin: req.headers.get("origin"),
    referer: req.headers.get("referer"),
    host: req.headers.get(WIDGET_HOST_HEADER),
    ownOrigin: req.nextUrl.origin,
  });

  // Same tenant resolution + allowed-origin enforcement as bootstrap: a
  // presence heartbeat must not be a weaker door than the widget it rides on.
  // A failed lookup is a 503 the widget retries, never a 404 "unknown token" (review 2026-12-14).
  let resolution: Awaited<ReturnType<typeof resolveCareTenantByEmbedToken>>;
  try {
    resolution = await resolveCareTenantByEmbedToken({
      embedToken: body.token,
      origin,
      userAgent: req.headers.get("user-agent"),
      // A heartbeat is not a load: only refusals are logged from here (review 2026-12-21).
      logSuccess: false,
    });
  } catch (e) {
    console.error("[care.widget] tenant lookup failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, reason: "unavailable" }, { status: 503, headers: { "Retry-After": "5" } });
  }

  if (!resolution.ok) {
    return NextResponse.json(
      { ok: false, reason: resolution.reason },
      { status: resolution.reason === "origin_rejected" ? 403 : 404 }
    );
  }

  // A heartbeat links a chat only when it proves it holds that chat: the chat's own session token
  // (x-care-session, the same proof the messages route asks for) must resolve to that conversation in
  // this tenant. Otherwise the visitor is still shown, with no chat link, so the Live Monitor never
  // offers an agent a chat the visitor does not own (or one from another tenant).
  let conversationId: string | null = null;
  const sessionToken = req.headers.get("x-care-session");
  if (body.conversationId && sessionToken) {
    try {
      const conversation = await getCareConversationByToken(sessionToken);
      if (
        conversation &&
        conversation.id === body.conversationId &&
        conversation.companyId === resolution.companyId
      ) {
        conversationId = conversation.id;
      }
    } catch {
      // Presence is best-effort: a failed lookup records the visitor without a chat link.
    }
  }

  await touchVisitorPresence({
    companyId: resolution.companyId,
    visitorId: body.visitorId,
    page: body.page ?? null,
    conversationId,
  });

  return NextResponse.json({ ok: true });
}
