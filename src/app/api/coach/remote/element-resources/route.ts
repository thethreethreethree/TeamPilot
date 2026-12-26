import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { requireSalesCoachManager, salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { cleanResourceUrl, cleanTitle, currentResources, isElementOf, PER_ELEMENT_MAX, type ResourceRow } from "@/lib/coach/remote/elementResources";

/**
 * /api/coach/remote/element-resources — learning resources on a scorecard element (RSS Phase 14b, 0416; Gong F15.16).
 *
 *   GET → { available, canEdit, resources: [{ key, elementId, title, url, createdAt }] } — the company's, read by anyone
 *        in it (the call page's card shows them under a low element).
 *   POST { kind: "add", rubric?, elementId, title, url } → a new resource on that element of that scorecard ("remote",
 *        the default, or "in_person" — 0453) (at most PER_ELEMENT_MAX standing).
 *   POST { kind: "remove", key } → takes it off (a new row, retired; 0416 is append-only).
 *
 * Written through the caller's own access: 0416's insert policy is the gate (a Sales Coach manager, as themselves).
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), rubric: z.enum(["remote", "in_person"]).default("remote"), elementId: z.string().max(80), title: z.string().max(400), url: z.string().max(1000) }).strict(),
  z.object({ kind: z.literal("remove"), key: z.string().uuid() }).strict(),
]);

type Db = Awaited<ReturnType<typeof createClient>>;
async function readAll(db: Db) {
  return fetchAllPagedResult<ResourceRow>(
    (f, t) => db.from("element_resources").select("id, resource_key, element_id, title, url, retired, created_at, rubric").order("id").range(f, t),
    { label: "element resources" },
  );
}

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-element-resources-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error } = await readAll(db);
  if (error) {
    if (MISSING.has(String((error as { code?: string }).code))) return NextResponse.json({ available: false, resources: [] });
    console.error(`[element-resources] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the learning resources." }, { status: 500 });
  }
  const canEdit = !!(await requireSalesCoachManager(req));
  return NextResponse.json({ available: true, canEdit, resources: currentResources(data ?? []) });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-element-resources-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const manager = await salesCoachManagerOrRefusal(req, "Only a manager can change learning resources.");
  if (manager instanceof NextResponse) return manager;
  const db = callerScopedDb(req) ?? (await createClient());
  const { data, error: rErr } = await readAll(db);
  if (rErr) {
    console.error(`[element-resources] read failed company=${ctx.companyId}: ${rErr.message}`);
    return NextResponse.json({ error: "Couldn't load the learning resources." }, { status: 500 });
  }
  const standing = currentResources(data ?? []);
  let row: Record<string, unknown>;
  if (body.kind === "add") {
    if (!isElementOf(body.rubric, body.elementId)) return NextResponse.json({ error: `That isn't an element of the ${body.rubric === "in_person" ? "in-person" : "phone & video"} scorecard.` }, { status: 400 });
    const title = cleanTitle(body.title);
    if (!title) return NextResponse.json({ error: "Give it a title of up to 120 characters." }, { status: 400 });
    const url = cleanResourceUrl(body.url);
    if (!url) return NextResponse.json({ error: "The link must start with https:// or be a page in the app (/dashboard/…)." }, { status: 400 });
    if (standing.filter((r) => r.rubric === body.rubric && r.elementId === body.elementId).length >= PER_ELEMENT_MAX) {
      return NextResponse.json({ error: `An element holds up to ${PER_ELEMENT_MAX} resources. Remove one first.` }, { status: 409 });
    }
    row = { company_id: ctx.companyId, resource_key: randomUUID(), rubric: body.rubric, element_id: body.elementId, title, url, retired: false, actor_id: ctx.userId };
  } else {
    const cur = standing.find((r) => r.key === body.key);
    if (!cur) return NextResponse.json({ error: "That resource is already gone." }, { status: 404 });
    row = { company_id: ctx.companyId, resource_key: cur.key, rubric: cur.rubric, element_id: cur.elementId, title: cur.title, url: cur.url, retired: true, actor_id: ctx.userId };
  }
  const { error } = await db.from("element_resources").insert(row);
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager can change learning resources." }, { status: 403 });
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: "Learning resources are not available on this account yet." }, { status: 503 });
    console.error(`[element-resources] write failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  }
  const after = await readAll(db);
  return NextResponse.json({ ok: true, resources: after.error ? null : currentResources(after.data ?? []) });
}
