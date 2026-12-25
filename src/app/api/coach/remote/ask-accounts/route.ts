import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { cleanHistory } from "@/lib/coach/remote/askPipeline";
import { askAccounts } from "@/lib/coach/remote/revenue/askAccounts";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { askAccountsRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";

export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/coach/remote/ask-accounts { question, scope: "mine" | "team", history? } — Ask across the accounts list
 * (C-AI-34; askAccounts.ts). Read through the caller's client: "team" is every account RLS lets the caller see.
 * `history`: the thread's earlier turns, kept by the page and never stored (the pipeline Ask's rule; cleanHistory).
 * The answer isn't saved, so the run holds a claim while it answers (askRunKey.askAccountsRunKey, aiRunClaim): the same
 * question on the same accounts and thread pressed again while it runs is a 409 with `building: true`, and nothing is
 * paid for twice.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-ask-accounts", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let body: { question?: unknown; scope?: unknown; history?: unknown; ids?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (question.length < 3 || question.length > 1000) return NextResponse.json({ error: "Ask a question (3 to 1000 characters)." }, { status: 400 });
  const scope = body.scope === "team" ? "team" : body.scope === undefined || body.scope === "mine" ? "mine" : null;
  if (!scope) return NextResponse.json({ error: "Whose accounts?" }, { status: 400 });
  // C-AI-35: the accounts the filters left on screen (narrows only; askAccounts reads through the caller's client).
  let only: string[] | undefined;
  if (body.ids !== undefined) {
    if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 2000 || !body.ids.every((x) => typeof x === "string" && UUID.test(x))) {
      return NextResponse.json({ error: "Which accounts?" }, { status: 400 });
    }
    only = [...new Set(body.ids as string[])];
  }

  const history = cleanHistory(body.history);
  // One paid answer at a time per asker, question, accounts and thread (sweep 2026-12-25): the answer is never saved, so
  // a second press while the first was still answering found nothing and paid again. It now gets the 409 busy answer.
  const key = askAccountsRunKey(ctx.userId, { question, scope, ids: only ?? null, history });
  return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "ask-accounts" }, async () => {
    const r = await askAccounts({ db: callerScopedDb(req) ?? (await createClient()), companyId: ctx.companyId, me: ctx.userId, scope, question, history, only });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
    return NextResponse.json({ answer: r.answer, citations: r.citations, accounts: r.accounts, capped: r.capped });
  });
}
