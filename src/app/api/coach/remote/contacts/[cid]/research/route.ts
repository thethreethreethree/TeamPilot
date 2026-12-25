import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { personaGet, personaPost } from "@/lib/coach/remote/revenue/personaResearchRun";

// PERSONA_MAX_S in personaResearchRun.ts; a segment config must be a literal.
export const maxDuration = 90;

/**
 * /api/coach/remote/contacts/:cid/research — Research before you reach out (Gong gap C-ACCT-12, internal-data version).
 *   GET  → { title, noTitle, rule, people, calls, record } — free, no AI: who matches and what the record holds.
 *   POST → { research, title, writtenAt } — on a press: what people with the same title raised on your own calls,
 *          each point cited and counted. Held by a run claim (a second press while it runs is a 409 `building`). Never
 *          stored. Everything is read through the caller's client (personaResearchRun.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const limited = rateLimit(req, { id: "remote-contact-research", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { cid } = await params;
  if (!UUID.test(cid)) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  return personaGet(callerScopedDb(req) ?? (await createClient()), cid);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ cid: string }> }) {
  const limited = rateLimit(req, { id: "remote-contact-research-run", windowMs: 60_000, max: 6 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { cid } = await params;
  if (!UUID.test(cid)) return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  return personaPost(callerScopedDb(req) ?? (await createClient()), { userId: ctx.userId, companyId: ctx.companyId }, cid);
}
