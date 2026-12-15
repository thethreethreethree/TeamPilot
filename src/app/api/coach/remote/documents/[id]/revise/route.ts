import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { reviseDocument } from "@/lib/coach/remote/coachDocuments";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/remote/documents/{id}/revise { instruction } → { version } | { suppressed: true } (RSS Phase 22b, F13.11).
 * The owner's document only; its calls opened as the caller; the AI rewrites the latest version (one Ask read, or a deep
 * read past 10 calls) and the result is appended as the next version (0427).
 */
// A revision of a document over 11-50 calls is a deep read: up to six AI calls.
export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-documents-revise", windowMs: 60_000, max: 6 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Which document?" }, { status: 400 });
  let body: { instruction?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const r = await reviseDocument({
    db: callerScopedDb(req) ?? (await createClient()),
    companyId: ctx.companyId,
    userId: ctx.userId,
    documentId: id,
    instruction: typeof body.instruction === "string" ? body.instruction : "",
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  if (r.suppressed) return NextResponse.json({ suppressed: true });
  return NextResponse.json({ version: r.version });
}
