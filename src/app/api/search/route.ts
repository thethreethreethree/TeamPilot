import { NextRequest, NextResponse } from "next/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { createClient } from "@/lib/supabase/server";
import { sanitizeOrIlikeTerm } from "@/lib/data/searchTerm";
import { runCallSearch } from "@/lib/coach/remote/search";

/**
 * GET /api/search?q=...
 *
 * Conversation Search v1 — single search box across:
 *   • files (title + description)
 *   • chat_messages (body)
 *   • support_messages (body, excluding internal notes)
 *   • accounts, deals and contacts by name (revenue Phase 12c, F12.4) — through the caller's client, so their RLS and the
 *     reporting tree decide; a failed read is reported (revenueFailed), never shown as "none".
 *   • sales calls by what was said (RSS Phase 5, F12.4) — through runCallSearch, the same function as Remote Sales →
 *     Search: the caller's RLS and reporting tree, sales calls only, trimmed lines already gone. A failed call search
 *     is reported (salesCallsFailed), never shown as "no calls".
 *
 * Results grouped by type. RLS enforces company isolation and
 * file access roles. Per founder red-pen 2026-06-19.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "search",
    windowMs: 60_000,
    max: 60,
  });
  if (limited) return limited;
  const auth = await getCurrentAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length === 0) {
    return NextResponse.json({
      files: [],
      chatMessages: [],
      supportMessages: [],
      salesCalls: [],
      accounts: [],
      deals: [],
      contacts: [],
    });
  }
  const sb = await createClient();
  // Sanitize before building the raw `.or(...ilike...)` filter below — an
  // unescaped comma/paren in a user query is PostgREST filter injection (§A13
  // shared guard). The parameterized `.ilike(col, term)` calls are already safe;
  // using the same sanitized term there is harmless.
  const term = `%${sanitizeOrIlikeTerm(q)}%`;

  // Files — ILIKE on title/description (RLS handles visibility)
  const filesPromise = sb
    .from("files")
    .select(
      "id, title, description, classification_lane, mime_type, created_at"
    )
    .is("deprecated_at", null)
    .or(`title.ilike.${term},description.ilike.${term}`)
    .order("created_at", { ascending: false })
    .limit(20);

  // Chat messages — body match
  const chatPromise = sb
    .from("chat_messages")
    .select("id, topic_id, body, author_id, created_at")
    .ilike("body", term)
    .eq("kind", "message")
    .order("created_at", { ascending: false })
    .limit(20);

  // Support messages — body match (visible-only)
  const supportPromise = sb
    .from("support_messages")
    .select("id, conversation_id, body, author_type, created_at")
    .ilike("body", term)
    .eq("is_internal_note", false)
    .order("created_at", { ascending: false })
    .limit(20);

  const callsPromise = q.length <= 200 ? runCallSearch(sb, { q }) : Promise.resolve(null);

  // Revenue Phase 12c (F12.4): accounts, deals and contacts by name, through the caller's client (their RLS + tree).
  const accountsPromise = sb.from("accounts_current").select("id, name").ilike("name", term).order("name").limit(20);
  const dealsPromise = sb.from("remote_prospects_current").select("id, name, organization, status").or(`name.ilike.${term},organization.ilike.${term}`).order("created_at", { ascending: false }).limit(20);
  const contactsPromise = sb.from("contacts_current").select("id, name, title, account_id").or(`name.ilike.${term},title.ilike.${term}`).order("name").limit(20);

  const [files, chats, supports, calls, accounts, deals, contacts] = await Promise.all([
    filesPromise,
    chatPromise,
    supportPromise,
    callsPromise,
    accountsPromise,
    dealsPromise,
    contactsPromise,
  ]);
  const revenueFailed = !!(accounts.error || deals.error || contacts.error);
  if (revenueFailed) console.error(`[search] revenue read failed: ${(accounts.error ?? deals.error ?? contacts.error)?.message}`);

  return NextResponse.json({
    files: files.data ?? [],
    chatMessages: chats.data ?? [],
    supportMessages: supports.data ?? [],
    salesCalls:
      calls && calls.ok
        ? calls.rows.slice(0, 20).map((r) => ({
            sessionId: r.sessionId,
            callLabel: r.callLabel,
            channel: r.channel,
            startedAt: r.startedAt,
            repName: r.repName,
            hits: r.hits.slice(0, 2),
          }))
        : [],
    salesCallsFailed: !!calls && !calls.ok,
    accounts: accounts.data ?? [],
    deals: deals.data ?? [],
    contacts: contacts.data ?? [],
    revenueFailed,
  });
}
