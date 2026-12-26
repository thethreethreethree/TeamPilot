import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { siteUrl } from "@/lib/siteUrl";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { collateralLink } from "@/lib/coach/remote/engage/collateral";
import { summarizeOpens, type SentCollateral } from "@/lib/coach/remote/engage/collateralLinks";

/**
 * /api/coach/remote/prospects/:pid/collateral-links — collateral added to an email on a deal, as a link that counts its
 * opens (0603; Gong gap C-DEAL-69, 2026-12-26).
 *   GET  → { available, links: [{ id, name, addedAt, by, opens, firstOpen, lastOpen }] } — newest first, at most 200.
 *   POST { templateId, key } → { url, name } — the elostate.com/l/<token> link to add to the email. `key` is the
 *        browser's id for the press: sent again after no answer it finds its first link and answers with that one.
 * Only COMPANY collateral is tracked (0603's insert check): a rep's personal collateral answers `personal` and the
 * screen adds its plain link. Everything is read and written as the caller, so the deal's own RLS decides.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING = new Set(["PGRST205", "42P01", "42883"]);
const Body = z.object({ templateId: z.string().regex(UUID), key: z.string().regex(UUID) });
const MAX_LINKS = 200;

type Db = SupabaseClient;
type LinkRow = { id: string; token: string; name: string; created_by: string | null; created_at: string; prospect_id: string };

async function dealOf(db: Db, pid: string) {
  const { data, error } = await db.from("remote_prospects_current").select("id").eq("id", pid).maybeSingle();
  return error ? "failed" : data ? "ok" : "none";
}

/** Always the site's own address, never the host this request came in on (a preview build, another name; cross-exam round 51). */
const linkUrl = (token: string) => `${siteUrl()}/l/${token}`;

async function byKey(db: Db, userId: string, key: string): Promise<LinkRow | null | "failed"> {
  const { data, error } = await db.from("collateral_links").select("id, token, name, created_by, created_at, prospect_id").eq("created_by", userId).eq("client_key", key).maybeSingle();
  if (error) return "failed";
  return (data as LinkRow | null) ?? null;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-collateral", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as Db;
  const deal = await dealOf(db, pid);
  if (deal === "failed") return NextResponse.json({ error: "Couldn't load the collateral added to emails." }, { status: 500 });
  if (deal === "none") return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const links = await db.from("collateral_links").select("id, name, created_by, created_at").eq("prospect_id", pid).order("created_at", { ascending: false }).limit(MAX_LINKS);
  if (links.error) {
    if (MISSING.has(String(links.error.code))) return NextResponse.json({ available: false, links: [] });
    return NextResponse.json({ error: "Couldn't load the collateral added to emails." }, { status: 500 });
  }
  const rows = (links.data ?? []) as Array<{ id: string; name: string; created_by: string | null; created_at: string }>;
  if (!rows.length) return NextResponse.json({ available: true, links: [] });
  const opens = await fetchAllPagedInResult<{ link_id: string; opened_at: string }>(
    rows.map((r) => r.id),
    (chunk, from, to) => db.from("collateral_link_opens").select("link_id, opened_at").in("link_id", chunk).order("id").range(from, to),
    { label: "collateral opens" },
  );
  if (opens.error) return NextResponse.json({ error: "Couldn't load the collateral added to emails." }, { status: 500 });
  const people = [...new Set(rows.map((r) => r.created_by).filter((x): x is string => Boolean(x)))];
  const names = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(
    people,
    (chunk, from, to) => db.from("profiles").select("id, full_name").in("id", chunk).order("id").range(from, to),
    { label: "collateral senders" },
  );
  // A name that can't be read is not worth losing the opens over: the row says "a teammate".
  const nameOf = new Map((names.data ?? []).map((p) => [String(p.id), p.full_name || "a teammate"]));
  const out: SentCollateral[] = summarizeOpens(rows, opens.data ?? []).map((l) => ({
    ...l,
    by: l.byId === ctx.userId ? "you" : (l.byId && nameOf.get(l.byId)) || "a teammate",
  }));
  return NextResponse.json({ available: true, links: out });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-collateral-add", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as Db;
  const FAILED = NextResponse.json({ error: "Couldn't make a tracked link just now.", untracked: true }, { status: 500 });

  // The same press sent again after no answer: its link is already made, so the same one is given back.
  const again = async () => {
    const before = await byKey(db, ctx.userId, body.key);
    if (before === "failed" || !before) return before;
    if (before.prospect_id !== pid) return "other" as const;
    return NextResponse.json({ url: linkUrl(before.token), name: before.name, already: true });
  };
  const first = await again();
  if (first === "failed") return FAILED;
  if (first === "other") return NextResponse.json({ error: "That press was for another deal.", untracked: true }, { status: 409 });
  if (first) return first;

  const deal = await dealOf(db, pid);
  if (deal === "failed") return FAILED;
  if (deal === "none") return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const t = await db.from("email_templates_current").select("template_id, kind, is_company, name, link_url").eq("template_id", body.templateId).maybeSingle();
  if (t.error) return FAILED;
  const item = t.data as { template_id: string; kind: string; is_company: boolean; name: string; link_url: string | null } | null;
  if (!item || item.kind !== "collateral" || !collateralLink(item.link_url)) return NextResponse.json({ error: "That collateral is no longer in the library.", gone: true }, { status: 404 });
  if (!item.is_company) return NextResponse.json({ error: "Opens are counted only for the company's collateral.", personal: true }, { status: 400 });

  const token = randomBytes(24).toString("base64url");
  const { error } = await db.from("collateral_links").insert({
    token, company_id: ctx.companyId, prospect_id: pid, template_id: item.template_id, name: item.name, link_url: item.link_url,
    created_by: ctx.userId, client_key: body.key,
  });
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: "Open tracking isn't set up on this account yet.", untracked: true }, { status: 503 });
    if (error.code === "23505") {
      // Sent twice at once: the other copy made it.
      const r = await again();
      if (r && r !== "failed" && r !== "other") return r;
    }
    // 42501: the library item changed between the read and the write (another tab renamed it, or it was removed).
    if (error.code === "42501") return NextResponse.json({ error: "That collateral changed just now. Pick it again.", gone: true }, { status: 409 });
    console.error(`[deal-collateral] add failed: ${error.message}`);
    return FAILED;
  }
  return NextResponse.json({ url: linkUrl(token), name: item.name });
}
