import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listDocuments, saveDocument } from "@/lib/coach/remote/coachDocuments";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * /api/coach/remote/documents — saved documents (RSS Phase 22b, Gong F13.11; 0427).
 *   GET  → { available, documents } — the caller's own documents, every version, newest first (calls hidden from them withheld).
 *   POST { title, sessionIds (1-50), content, citations } → { id } — an Ask answer kept as version 1. Every call is opened
 *        through the caller's client first; citations are kept only when they point into those calls.
 * Writes go through coachDocuments.ts (admin client, after the caller's own reads); no client writes (0427 header).
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-documents-list", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const r = await listDocuments(ctx.companyId, ctx.userId);
  if (!r.available) return NextResponse.json({ available: false, error: "Couldn't load your documents — try again." }, { status: 500 });
  return NextResponse.json(r);
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-documents-save", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let body: { title?: unknown; sessionIds?: unknown; content?: unknown; citations?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const sessionIds = Array.isArray(body.sessionIds) ? body.sessionIds.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)) : [];
  if (!Array.isArray(body.sessionIds) || sessionIds.length !== body.sessionIds.length) return NextResponse.json({ error: "Which calls?" }, { status: 400 });
  const r = await saveDocument({
    db: callerScopedDb(req) ?? (await createClient()),
    companyId: ctx.companyId,
    userId: ctx.userId,
    title: typeof body.title === "string" ? body.title : "",
    sessionIds,
    content: typeof body.content === "string" ? body.content : "",
    citations: body.citations,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id }, { status: 201 });
}
