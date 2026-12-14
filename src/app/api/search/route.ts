import { NextRequest, NextResponse } from "next/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { createClient } from "@/lib/supabase/server";
import { sanitizeOrIlikeTerm } from "@/lib/data/searchTerm";
import { runCallSearch } from "@/lib/coach/remote/search";
import { createAdminClient } from "@/lib/supabase/admin";
import { coOwnedDealIds } from "@/lib/coach/remote/revenue/dealSplits";

/**
 * GET /api/search?q=...
 *
 * Conversation Search v1 — single search box across:
 *   • files (title + description)
 *   • chat_messages (body)
 *   • support_messages (body, excluding internal notes)
 *   • accounts, deals and contacts by name (revenue Phase 12c, F12.4) — through the caller's client, so their RLS and the
 *     reporting tree decide; a failed read is reported (revenueFailed), never shown as "none". Deals the caller only
 *     co-owns (0395) are added the way the pipeline adds them: the co-owner check, then a read pinned to their company.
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

  const coOwnedPromise = coOwnedMatches(auth.userId, auth.companyId, term);

  const [files, chats, supports, calls, accounts, deals, contacts, coOwned] = await Promise.all([
    filesPromise,
    chatPromise,
    supportPromise,
    callsPromise,
    accountsPromise,
    dealsPromise,
    contactsPromise,
    coOwnedPromise,
  ]);
  // Files and messages too (review 2026-12-14): a failed read here showed as no results, with the page saying the
  // rest was complete.
  const messagesFailed = !!(files.error || chats.error || supports.error);
  if (messagesFailed) console.error(`[search] files/messages read failed: ${(files.error ?? chats.error ?? supports.error)?.message}`);
  const revenueFailed = !!(accounts.error || deals.error || contacts.error || coOwned === null);
  if (revenueFailed) console.error(`[search] revenue read failed: ${(accounts.error ?? deals.error ?? contacts.error)?.message ?? "co-owned deals"}`);
  // A contact links to its account only when the caller can open that account (accounts through a deal, contacts through
  // a call — 2026-11-30 review): asked through their own client, so the account page's own rule decides (§2.2).
  const contactRows = (contacts.data ?? []) as Array<{ id: string; account_id: string | null }>;
  const accountIds = [...new Set(contactRows.map((c) => c.account_id).filter((x): x is string => !!x))];
  let openAccounts: Set<string> | null = new Set();
  if (accountIds.length) {
    const { data: acc, error: accErr } = await sb.from("accounts_current").select("id").in("id", accountIds.slice(0, 150));
    if (accErr) console.error(`[search] contact account read failed: ${accErr.message}`);
    openAccounts = accErr ? null : new Set(((acc ?? []) as Array<{ id: string }>).map((a) => a.id));
  }
  const contactsOut = contactRows.map((c) => ({ ...c, accountOpen: !!c.account_id && openAccounts !== null && openAccounts.has(c.account_id) }));
  const dealRows = (deals.data ?? []) as Array<{ id: string }>;
  const seen = new Set(dealRows.map((d) => d.id));
  const allDeals = [...dealRows, ...(coOwned ?? []).filter((d) => !seen.has(d.id))].slice(0, 20);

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
    deals: allDeals,
    contacts: contactsOut,
    revenueFailed: revenueFailed || openAccounts === null,
    messagesFailed,
  });
}

/**
 * Deals the caller co-owns but isn't the rep on, matching the search (0395, founder picker 2026-11-28 "Co-owners see
 * deals they co-own"): the same check the pipeline uses (coOwnedDealIds), then a service-role read pinned to the
 * caller's company and to exactly those ids. Null on a failed read, so the screen says so rather than "none".
 */
async function coOwnedMatches(userId: string, companyId: string, term: string): Promise<Array<{ id: string; name: string | null; organization: string | null; status: string }> | null> {
  const admin = createAdminClient();
  const ids = await coOwnedDealIds(admin, userId);
  if (ids === null) return null;
  if (ids.length === 0) return [];
  const { data, error } = await admin
    .from("remote_prospects_current")
    .select("id, name, organization, status")
    .eq("company_id", companyId)
    .in("id", ids.slice(0, 150))
    .or(`name.ilike.${term},organization.ilike.${term}`)
    .order("created_at", { ascending: false })
    .limit(20);
  return error ? null : ((data ?? []) as Array<{ id: string; name: string | null; organization: string | null; status: string }>);
}
