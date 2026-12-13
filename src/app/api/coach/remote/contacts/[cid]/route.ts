import { after, NextRequest, NextResponse } from "next/server";
import { contactChange, sendContactChangeAlerts } from "@/lib/coach/remote/revenue/contactChange";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { AccountReadError, contactDetail } from "@/lib/coach/remote/revenue/accounts";
import { createAdminClient } from "@/lib/supabase/admin";
import { optedOutContacts } from "@/lib/coach/remote/engage/optOut";

/**
 * GET /api/coach/remote/contacts/:cid → { contact, account, deals, dealNames, timeline, doNotContact } (gap C-ACCT-13,
 * the contact page), through the CALLER's client: a contact they can't see is a 404; a failed read is a 500, never an
 * empty page. doNotContact (0465, C-ENG-23): { flag } — the contact's own flag; { optedOut } — optOut.ts's verdict
 * (the flag OR a flow's opt-out), consumed, never re-derived; null when it couldn't be checked.
 * POST /api/coach/remote/contacts/:cid { kind: "name" | "title" | "account" | "email" | "phone", value } — one new fact about a contact, as
 * an EVENT (§3.1), through the CALLER's client: contact_events' insert policy (they can see the contact, and the account
 * for an account change) is the gate; 0370's trigger keeps the account inside the company.
 * 0487: a real title change, or a move off an account, tells the reps of the contact's open deals (contactChange.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("name"), value: z.string().trim().min(1).max(80) }),
  z.object({ kind: z.literal("title"), value: z.string().trim().max(80).nullable() }),
  z.object({ kind: z.literal("account"), value: z.string().regex(UUID).nullable() }),
  // 0377: where to send an email step and what a call step dials.
  z.object({ kind: z.literal("email"), value: z.string().trim().max(254).email().nullable() }),
  z.object({ kind: z.literal("phone"), value: z.string().trim().regex(/^\+?[0-9 ().-]{6,30}$/).nullable() }),
  // 0465 (C-ENG-23): anyone who sees the contact turns it on; only a manager or admin turns it off (the policy decides).
  z.object({ kind: z.literal("do_not_contact"), value: z.boolean() }),
]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const limited = rateLimit(req, { id: "remote-contact-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { cid } = await params;
  if (!UUID.test(cid)) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    const d = await contactDetail(db, cid);
    if (!d) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
    // The verdict reads every rep's enrolments (service role, pinned to the company) — only after the caller's own client
    // showed them this contact.
    const out = await optedOutContacts(createAdminClient(), ctx.companyId, [cid]);
    return NextResponse.json({ ...d, doNotContact: { flag: d.doNotContactFlag, optedOut: out === "failed" ? null : out.has(cid) } });
  } catch (e) {
    if (!(e instanceof AccountReadError)) throw e;
    console.error(`[contact] read failed id=${cid}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't load this contact." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const limited = rateLimit(req, { id: "remote-contact-write", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { cid } = await params;
  if (!UUID.test(cid)) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: c, error: cErr } = await db.from("contacts").select("id, company_id").eq("id", cid).maybeSingle();
  if (cErr) return NextResponse.json({ error: "Couldn't read this contact." }, { status: 500 });
  if (!c) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  const value =
    body.kind === "do_not_contact" ? { on: body.value }
    : body.kind === "account" ? { account_id: body.value }
    : body.kind === "title" || body.kind === "email" || body.kind === "phone" ? { text: body.value || null }
    : { text: body.value };
  // 0487 (C-DEAL-54, C-DEAL-27): the value before this one, read as the caller, so a real title change or a move off
  // an account can tell the reps of the contact's open deals. A failed read only means no alert — the change still saves.
  const watch = body.kind === "title" || body.kind === "account";
  const { data: prior } = watch
    ? await db.from("contact_events").select("value").eq("contact_id", cid).eq("kind", body.kind).order("id", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const row = { contact_id: cid, company_id: c.company_id, kind: body.kind, value, actor_id: ctx.userId };
  const { data: saved, error } = watch
    ? await db.from("contact_events").insert(row).select("id").maybeSingle()
    : { data: null as { id?: unknown } | null, error: (await db.from("contact_events").insert(row)).error };
  const change = !error && watch ? contactChange(body.kind, (prior as { value?: unknown } | null)?.value ?? null, value) : null;
  if (change && saved?.id !== undefined) {
    const leftAccount = change === "left" ? String(((prior as { value?: { account_id?: unknown } } | null)?.value?.account_id) ?? "") || null : null;
    after(() => sendContactChangeAlerts(createAdminClient(), { companyId: String(c.company_id), contactId: cid, eventId: String(saved.id), change, leftAccount, actor: ctx.userId }));
  }
  if (error) {
    if (body.kind === "do_not_contact" && error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can clear do-not-contact." }, { status: 403 });
    console.error(`[contact] event failed id=${cid}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that change." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
