import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { draftGet, draftPost } from "@/lib/coach/remote/revenue/playbookDraftRun";

// DRAFT_MAX_S in playbookDraftRun.ts; a segment config must be a literal.
export const maxDuration = 120;

/**
 * /api/coach/remote/playbooks/draft — Draft a playbook from your won deals (Gong C-PLAT-04 (2026-12-26)).
 *   GET  → { sample: { won, lost, calls }, minWon, canDraft, tooFew? } — free, no AI: what a draft would read.
 *   POST {} → { draft: { elements, failures }, sample, writtenAt } — on a press: proposed elements, each with what the
 *        won-deal calls established, how many won and lost deals' calls touched it, and up to 3 cited moments, plus
 *        patterns heard on lost-deal calls. Held by a run claim (a second press while it runs is a 409 `building`).
 *        Nothing is saved: "Use as our playbook" on the page sends the playbooks route's custom POST.
 * A manager or admin only (playbookDraftRun.mayDraft: the playbook write's own verdict, CLAUDE.md §2.2). Everything is
 * read through the caller's client.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-playbook-draft-read", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  return draftGet(callerScopedDb(req) ?? (await createClient()), { userId: ctx.userId, companyId: ctx.companyId });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-playbook-draft-run", windowMs: 60_000, max: 4 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  return draftPost(callerScopedDb(req) ?? (await createClient()), { userId: ctx.userId, companyId: ctx.companyId });
}
