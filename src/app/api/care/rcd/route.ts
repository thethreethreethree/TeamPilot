import { NextResponse } from "next/server";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { isMissingRelationError } from "@/lib/coach/v5/migrationGuard";

/**
 * GET /api/care/rcd — list the tenant's captured RCD (Raw Conversation Data) conversations,
 * most recent first, for the RCD panel in the C.A.R.E app. Spec:
 * docs/feature-specs/RCD-RAW-CONVERSATION-DATA.md.
 *
 * Session-authed (requireCareAgent); reads through the RLS client, so the tenant SELECT
 * policy (0194) scopes rows to the caller's company. DEGRADE (A34): if 0194 isn't applied,
 * the table is missing and we return an empty list (the panel shows an empty state). Any other
 * read error is a 500 (review 2026-12-14): an empty list would tell the agent nothing was captured.
 */

export const runtime = "nodejs";

export async function GET() {
  const auth = await requireCareAgent();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.sb
    .from("care_rcd_conversations")
    .select("id, channel, source_url, message_count, captured_at, captured_by")
    .order("captured_at", { ascending: false })
    .limit(100);

  if (error) {
    // Only a missing table (0194 unapplied) degrades to empty; a real read failure is a 500, so the panel shows its
    // error state instead of "no captures" (error-as-no-data, review 2026-12-14).
    if (isMissingRelationError(error)) return NextResponse.json({ conversations: [] });
    console.error("[rcd list] read failed:", error);
    return NextResponse.json({ error: "Couldn't load the captured conversations." }, { status: 500 });
  }

  const conversations = data ?? [];

  // A first-message PREVIEW so the agent can tell multiple same-channel captures apart at a glance
  // (a plain list of "WhatsApp · N messages" is indistinguishable). ONE batched query for seq 0 of
  // every listed conversation — not N+1. Best-effort: on any error the previews are simply absent.
  let previewByConv = new Map<string, string>();
  if (conversations.length > 0) {
    try {
      const ids = conversations.map((c) => c.id as string);
      const { data: firsts } = await auth.sb
        .from("care_rcd_messages")
        .select("conversation_id, body")
        .in("conversation_id", ids)
        .eq("seq", 0);
      previewByConv = new Map(
        (firsts ?? [])
          .filter((m) => typeof m.body === "string" && (m.body as string).trim())
          .map((m) => [m.conversation_id as string, (m.body as string).trim().slice(0, 140)])
      );
    } catch {
      /* previews are optional */
    }
  }

  return NextResponse.json({
    conversations: conversations.map((c) => ({ ...c, preview: previewByConv.get(c.id as string) ?? null })),
  });
}
