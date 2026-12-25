import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { currentValues, isPressKey, personalValue, readList, withField, type PersonalField } from "@/lib/coach/remote/revenue/personalFields";

/**
 * /api/coach/remote/prospects/:pid/my-fields — the caller's OWN fields on a deal (0600; Gong gap C-DEAL-63).
 *   GET           → { available, listId, fields, values } — the caller's list and this deal's current values.
 *   GET ?key=<id> → { landed } — whether the caller's press with that key was saved (the read-back after no answer).
 *   POST { action: "add", key, base, name, type } | { action: "remove", key, base, fieldId }
 *        { action: "write", key, fieldId, value } | { action: "clear", key, fieldId }
 * Everything goes through the CALLER's own client, so owner-only RLS decides: nobody else's fields can be read or
 * written here, and a deal the caller can't open is not found. `key` is the browser's id for one press: a press sent
 * again after no answer finds its first row and answers "already", never a second row. `base` is the list the change was
 * made from; a list changed since (another tab) answers `changed`, and the screen reads it again.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING = new Set(["PGRST205", "42P01", "42883"]);
const Key = z.string().refine(isPressKey, "key");
const FieldId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const Base = z.number().int().positive().nullable();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), key: Key, base: Base, name: z.string().max(200), type: z.string().max(20) }),
  z.object({ action: z.literal("remove"), key: Key, base: Base, fieldId: FieldId }),
  z.object({ action: z.literal("write"), key: Key, fieldId: FieldId, value: z.union([z.string().max(500), z.number(), z.boolean()]) }),
  z.object({ action: z.literal("clear"), key: Key, fieldId: FieldId }),
]);
const CHANGED = "Your fields changed since you opened them. What they hold now is shown.";

type Db = SupabaseClient;

async function dealOf(db: Db, pid: string) {
  const { data, error } = await db.from("remote_prospects_current").select("id").eq("id", pid).maybeSingle();
  return error ? "failed" : data ? "ok" : "none";
}

async function readListRow(db: Db, userId: string): Promise<{ listId: number | null; fields: PersonalField[] } | "missing" | "failed"> {
  const { data, error } = await db.from("personal_deal_fields_current").select("id, fields").eq("owner_id", userId).maybeSingle();
  if (error) return MISSING.has(String(error.code)) ? "missing" : "failed";
  return data ? { listId: Number(data.id), fields: readList(data.fields) } : { listId: null, fields: [] };
}

/** Whether the caller's press with this key was saved — a list change or a value (owner-only RLS: only their own rows). */
async function landed(db: Db, userId: string, key: string): Promise<boolean | null> {
  const [s, v] = await Promise.all([
    db.from("personal_deal_field_sets").select("id").eq("owner_id", userId).eq("client_key", key).limit(1),
    db.from("personal_deal_field_values").select("id").eq("owner_id", userId).eq("client_key", key).limit(1),
  ]);
  if (s.error || v.error) return null;
  return (s.data ?? []).length > 0 || (v.data ?? []).length > 0;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-my-fields", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as Db;
  const key = req.nextUrl.searchParams.get("key");
  if (key !== null) {
    if (!isPressKey(key)) return NextResponse.json({ error: "Unknown press." }, { status: 400 });
    const l = await landed(db, ctx.userId, key);
    if (l === null) return NextResponse.json({ error: "Couldn't check whether that saved." }, { status: 500 });
    return NextResponse.json({ landed: l });
  }
  const deal = await dealOf(db, pid);
  if (deal === "failed") return NextResponse.json({ error: "Couldn't load your fields." }, { status: 500 });
  if (deal === "none") return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const list = await readListRow(db, ctx.userId);
  if (list === "missing") return NextResponse.json({ available: false });
  if (list === "failed") return NextResponse.json({ error: "Couldn't load your fields." }, { status: 500 });
  if (!list.fields.length) return NextResponse.json({ available: true, listId: list.listId, fields: [], values: [] });
  // The latest row per field (the view), only this deal, only the caller's own (RLS) — at most one row per field.
  type Live = { field_id: string; field_type: string; action: string; value: unknown; created_at: string };
  const { data: live, error } = await fetchAllPagedInResult<Live>(
    list.fields.map((f) => f.id),
    (chunk, from, to) => db.from("personal_deal_field_values_live").select("field_id, field_type, action, value, created_at").eq("owner_id", ctx.userId).eq("prospect_id", pid).in("field_id", chunk).order("id").range(from, to),
    { label: "my deal fields" },
  );
  if (error) return NextResponse.json({ error: "Couldn't load your fields." }, { status: 500 });
  return NextResponse.json({ available: true, listId: list.listId, fields: list.fields, values: currentValues(list.fields, live ?? []) });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-my-fields-write", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as Db;
  const deal = await dealOf(db, pid);
  if (deal === "failed") return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  if (deal === "none") return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  // The same press sent again (no answer the first time): it is already saved, so nothing is written twice.
  const before = await landed(db, ctx.userId, body.key);
  if (before === null) return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  if (before) return NextResponse.json({ ok: true, already: true });
  const list = await readListRow(db, ctx.userId);
  if (list === "missing") return NextResponse.json({ error: "Your own fields are not available on this account yet." }, { status: 503 });
  if (list === "failed") return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });

  // A unique-key refusal is either this press (sent twice at once) or a change made from the same list elsewhere.
  const refused = async (code: string | undefined) => {
    if (code === "23505" && (await landed(db, ctx.userId, body.key))) return NextResponse.json({ ok: true, already: true });
    if (code === "23505" || code === "42501") return NextResponse.json({ error: CHANGED, changed: true }, { status: 409 });
    return null;
  };

  if (body.action === "add" || body.action === "remove") {
    if ((body.base ?? null) !== list.listId) return NextResponse.json({ error: CHANGED, changed: true }, { status: 409 });
    let next: PersonalField[] | string;
    if (body.action === "add") next = withField(list.fields, body.key, body.name, body.type);
    else next = list.fields.some((f) => f.id === body.fieldId) ? list.fields.filter((f) => f.id !== body.fieldId) : CHANGED;
    if (typeof next === "string") return NextResponse.json(next === CHANGED ? { error: CHANGED, changed: true } : { error: next }, { status: next === CHANGED ? 409 : 400 });
    const { error } = await db.from("personal_deal_field_sets").insert({ company_id: ctx.companyId, owner_id: ctx.userId, prev_id: list.listId, fields: next, client_key: body.key });
    if (error) {
      const r = await refused(error.code);
      if (r) return r;
      console.error(`[deal-my-fields] list failed: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save your fields." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  const f = list.fields.find((x) => x.id === body.fieldId);
  if (!f) return NextResponse.json({ error: CHANGED, changed: true }, { status: 409 });
  const value = body.action === "write" ? personalValue(f, body.value) : null;
  if (body.action === "write" && !value) return NextResponse.json({ error: f.type === "date" ? "Give a real date." : f.type === "number" ? "Give a number." : "That value doesn't fit this field." }, { status: 400 });
  const { error } = await db.from("personal_deal_field_values").insert({
    company_id: ctx.companyId, owner_id: ctx.userId, prospect_id: pid, field_id: f.id, field_type: f.type, action: body.action, value, client_key: body.key,
  });
  if (error) {
    const r = await refused(error.code);
    if (r) return r;
    console.error(`[deal-my-fields] value failed deal=${pid}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that value." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
