import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { sendPushToUsers, type PushPayload } from "@/lib/notifications/sender";
import { deriveNotifyRecipients } from "@/lib/notifications/recipients";

/**
 * POST /api/notifications/notify-message
 *
 * Team Chat PWA — Phase 2.2 fan-out endpoint.
 *
 * The client fires this fire-and-forget after a chat message lands.
 * The route:
 *   1. Verifies the caller authored the message (anti-spoof — you
 *      can't trigger notifications for messages you didn't send)
 *   2. Looks up the topic's participants
 *   3. Excludes the sender + anyone without push subscriptions
 *   4. Sends a push payload to the rest
 *
 * Failures are swallowed so a notification problem never makes the
 * message-send feel broken. The message has already landed by the
 * time this route is called.
 *
 * Rate limit: 60/min/user — each message triggers one call, and
 * realistic chat throughput stays well under this.
 */

const NotifyMessageSchema = z.object({
  topicId: z.string().uuid(),
  messageId: z.string().uuid(),
  /** Truncated body for the notification preview. Client sends ≤120
   *  chars; we cap server-side anyway. */
  // Accepted for older clients and IGNORED (review 2026-12-14): the push used these as sent, so a member could make
  // every participant's lock screen show text under any name and any topic title. The server reads all three now.
  bodyPreview: z.string().max(200).optional(),
  authorName: z.string().max(200).optional(),
  topicTitle: z.string().max(200).optional(),
});

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "notifications-notify-message",
    windowMs: 60_000,
    max: 60,
  });
  if (limited) return limited;

  const body = await readBody(req, NotifyMessageSchema);
  if (body instanceof NextResponse) return body;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Anti-spoof: only the message's actual author can trigger
  // notifications for that message. RLS would block reading a
  // message the user doesn't have access to, so an unauthorized
  // caller will get null here.
  const { data: msg, error: msgErr } = await supabase
    .from("chat_messages")
    .select("author_id, company_id, topic_id, body")
    .eq("id", body.messageId)
    .maybeSingle();
  // A failed read is not a refusal (review 2026-12-14): it answered 403 Not allowed to the message's own author.
  if (msgErr) {
    console.error(`[notify-message] message read failed: ${msgErr.message}`);
    return NextResponse.json({ error: "Couldn't send notifications just now." }, { status: 500 });
  }
  if (!msg || msg.author_id !== auth.user.id || msg.topic_id !== body.topicId) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  // Fetch topic participants — every member of the company can in
  // principle see the topic, but we only notify users who've actively
  // engaged (sent a message OR joined explicitly). This keeps push
  // volume sane.
  //
  // The simplest "engagement" signal: anyone who's sent at least one
  // non-system message in this topic recently. We grab the distinct
  // author_id set from the last N messages.
  const admin = createAdminClient();
  // BUGFIX 2026-07-16 (open push-delivery issue): recipients are "sent a message
  // OR joined explicitly" per the intent below — but the code only queried recent
  // message AUTHORS, never the participants table. So a user ADDED to a topic who
  // hadn't yet sent a message (the recipient of a first message — the notification
  // that matters most) got NOTHING, even though subscribed. We now UNION active
  // explicit participants (chat_participants, left_at IS NULL, member/admin — an
  // observer isn't "actively engaged") with the recent authors. Strictly additive:
  // no one previously notified loses it; the missing case is now covered.
  const [{ data: recentAuthors, error: authorsErr }, { data: parts, error: partsErr }] = await Promise.all([
    admin
      .from("chat_messages")
      .select("author_id")
      .eq("topic_id", body.topicId)
      .eq("company_id", msg.company_id)
      .eq("kind", "message")
      .not("author_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(50),
    // Every participant row, left ones included: an author who LEFT is excluded below.
    admin
      .from("chat_participants")
      .select("user_id, role, left_at")
      .eq("topic_id", body.topicId),
  ]);

  // A failed recipients read left nobody to notify and answered notified 0, so the people added to a topic missed
  // its first message with nothing in the logs (review 2026-12-14). Now it fails loud.
  if (authorsErr || partsErr) {
    console.error(`[notify-message] recipients read failed: ${(authorsErr ?? partsErr)?.message}`);
    return NextResponse.json({ error: "Couldn't send notifications just now." }, { status: 500 });
  }
  const rows = (parts ?? []) as Array<{ user_id: string | null; role: string; left_at: string | null }>;
  const recipientIds = deriveNotifyRecipients({
    authorIds: (recentAuthors ?? []).map((r) => r.author_id as string | null),
    participantIds: rows.filter((p) => !p.left_at && (p.role === "admin" || p.role === "member")).map((p) => p.user_id),
    leftIds: rows.filter((p) => !!p.left_at).map((p) => p.user_id),
    senderId: auth.user!.id,
  });

  if (recipientIds.length === 0) {
    return NextResponse.json({ notified: 0 });
  }

  // The words come from the record, not the request: the saved message, the author's own name, the topic's title.
  const [{ data: author }, { data: topic }] = await Promise.all([
    admin.from("profiles").select("full_name").eq("company_id", msg.company_id).eq("id", auth.user.id).maybeSingle(),
    admin.from("chat_topics").select("title").eq("company_id", msg.company_id).eq("id", body.topicId).maybeSingle(),
  ]);
  const preview = String(msg.body ?? "").trim();
  const payload: PushPayload = {
    title: `${(author?.full_name as string | null) || "A teammate"} in ${(topic?.title as string | null) || "a topic"}`,
    body: (preview || "New message").slice(0, 120),
    url: `/dashboard/chats/${body.topicId}`,
    // Same tag for all messages in a topic — multiple new messages
    // collapse into a single notification per device.
    tag: `topic:${body.topicId}`,
  };

  // Fire fan-out, but don't block on it from the response side. The
  // user already saw their own message land; this is purely
  // server-to-recipient.
  const result = await sendPushToUsers({ userIds: recipientIds, payload });

  return NextResponse.json({
    notified: result.sent,
    failed: result.failed,
    skipped: result.skipped,
  });
}
