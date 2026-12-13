import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";

/**
 * /api/coach/remote/notes — notes on a deal, a contact or an account (0464, 0503; Gong gaps C-DEAL-09, C-ACCT-18, C-ACCT-21).
 *   GET ?subject=deal|contact|account&id=<uuid> → { notes: [{ id, body, by, byName, at, mine }] }, newest first. The caller's
 *        own client reads subject_notes_current, so a deal or contact they can't see has no notes (0464's policy).
 *   POST { action: "write", subject, id, body } → a note (1–2000 characters).
 *   POST { action: "remove", noteId } → takes one of the caller's own notes off (an appended 'remove'; nothing edited).
 * Every write goes through the caller's client: 0464's insert policy (the subject is visible; only the author removes)
 * is the gate, and its refusal is said as one.
 */
const UUID = z.string().uuid();
const SUBJECT = z.enum(["deal", "contact", "account"]);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("write"), subject: SUBJECT, id: UUID, body: z.string().trim().min(1).max(2000) }),
  z.object({ action: z.literal("remove"), noteId: z.number().int().positive() }),
]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-notes-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const subject = SUBJECT.safeParse(req.nextUrl.searchParams.get("subject"));
  const id = UUID.safeParse(req.nextUrl.searchParams.get("id"));
  if (!subject.success || !id.success) return NextResponse.json({ error: "Which deal, contact or account?" }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await db.from("subject_notes_current").select("id, body, actor_id, created_at").eq("subject", subject.data).eq("subject_id", id.data).order("id", { ascending: false }).limit(200);
  if (error) {
    console.error(`[notes] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the notes." }, { status: 500 });
  }
  const rows = (data ?? []) as Array<{ id: number; body: string; actor_id: string; created_at: string }>;
  const ids = [...new Set(rows.map((r) => r.actor_id))];
  // Names only; a failed read says "A teammate" rather than hiding the notes.
  const people = ids.length ? await db.from("profiles").select("id, full_name").in("id", ids) : { data: [], error: null };
  if (people.error) console.error(`[notes] author names read failed company=${ctx.companyId}: ${people.error.message}`);
  const name = new Map(((people.data ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
  return NextResponse.json({
    notes: rows.map((r) => ({ id: Number(r.id), body: r.body, by: r.actor_id, byName: name.get(String(r.actor_id)) || "A teammate", at: r.created_at, mine: r.actor_id === ctx.userId })),
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-notes-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  if (body.action === "write") {
    const { error } = await db.from("subject_notes").insert({ company_id: ctx.companyId, subject: body.subject, subject_id: body.id, action: "write", body: body.body, actor_id: ctx.userId });
    if (error) {
      if (error.code === "42501") return NextResponse.json({ error: "That deal or contact isn't one you can add notes to." }, { status: 403 });
      console.error(`[notes] write failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save the note." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }
  // The note's own subject, read through the caller's client: a note they can't see is "not found", never confirmed.
  const { data: n, error: nErr } = await db.from("subject_notes_current").select("subject, subject_id").eq("id", body.noteId).maybeSingle();
  if (nErr) {
    console.error(`[notes] note read failed company=${ctx.companyId}: ${nErr.message}`);
    return NextResponse.json({ error: "Couldn't remove the note." }, { status: 500 });
  }
  if (!n) return NextResponse.json({ error: "That note isn't there any more." }, { status: 404 });
  const { error } = await db.from("subject_notes").insert({ company_id: ctx.companyId, subject: n.subject, subject_id: n.subject_id, action: "remove", note_id: body.noteId, actor_id: ctx.userId });
  // Only the author: 0464's policy decides, and its refusal is the answer (§2.2 — not re-checked here).
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only the person who wrote a note can remove it." }, { status: 403 });
    console.error(`[notes] remove failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't remove the note." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
