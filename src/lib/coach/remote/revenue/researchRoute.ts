import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { gatherAccount, gatherDeal, readResearchReport, researchWriting, writeResearchReport, type Subject } from "./researchReportRun";

/**
 * The research report's two routes (C-AI-31 / C-AI-11), one handler for a deal and an account alike, so the two can't
 * drift: /api/coach/remote/prospects/:pid/research and /api/coach/remote/accounts/:aid/research.
 *   GET  → { available, report, createdAt, stale, writing, calls, linked } — the newest report this reader may see,
 *          whether the calls or the record changed since, and whether one for the current basis is being written now.
 *   POST → write one now (once per basis; a second press while it runs is told it is being written, never run twice).
 * The route authenticates the caller and passes its client; every read of the subject, its calls and its record goes
 * through that client. The report is stored with the service role after those reads.
 */
const WORD: Record<Subject, string> = { deal: "deal", account: "account" };

type Ctx = { userId: string; companyId: string };

async function open(db: SupabaseClient, subject: Subject, id: string): Promise<{ companyId: string } | null | "failed"> {
  const { data, error } = await (subject === "deal" ? db.from("remote_prospects") : db.from("accounts")).select("id, company_id").eq("id", id).maybeSingle();
  if (error) {
    console.error(`[research] ${subject} read failed ${id}: ${error.message}`);
    return "failed";
  }
  return data ? { companyId: String((data as { company_id: string }).company_id) } : null;
}

const gather = (db: SupabaseClient, subject: Subject, id: string) => (subject === "deal" ? gatherDeal(db, id) : gatherAccount(db, id));
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });

export async function researchGet(_req: NextRequest, db: SupabaseClient, ctx: Ctx, subject: Subject, id: string) {
  const w = WORD[subject];
  const row = await open(db, subject, id);
  if (row === "failed") return fail(`Couldn't read this ${w}.`, 500);
  if (!row) return fail(`${w === "deal" ? "Deal" : "Account"} not found.`, 404);
  const g = await gather(db, subject, id);
  if (g === "failed") return fail(`Couldn't read this ${w}'s calls and record.`, 500);
  if (g === "hidden") return fail(`${w === "deal" ? "Deal" : "Account"} not found.`, 404);
  // The same basis the write stores (gather works it out once, CLAUDE.md §2.2).
  const basis = g.basis;
  const admin = createAdminClient();
  const found = await readResearchReport(db, admin, { subject, id, viewerId: ctx.userId, basis });
  if (found === "missing") return NextResponse.json({ available: false });
  if (found === "failed") return fail(`Couldn't read this ${w}'s research report.`, 500);
  const current = found !== null && found.basis === basis;
  const writing = current ? false : await researchWriting(admin, { subject, id, companyId: row.companyId, basis });
  return NextResponse.json({
    available: true,
    report: found?.report ?? null,
    createdAt: found?.createdAt ?? null,
    stale: found ? !current : false,
    writing,
    calls: g.calls.length,
    linked: g.linked,
  });
}

export async function researchPost(_req: NextRequest, db: SupabaseClient, ctx: Ctx, subject: Subject, id: string) {
  const w = WORD[subject];
  const row = await open(db, subject, id);
  if (row === "failed") return fail(`Couldn't read this ${w}.`, 500);
  if (!row) return fail(`${w === "deal" ? "Deal" : "Account"} not found.`, 404);
  const g = await gather(db, subject, id);
  if (g === "failed") return fail(`Couldn't read this ${w}'s calls and record, so no report was written. Try again.`, 500);
  if (g === "hidden") return fail(`${w === "deal" ? "Deal" : "Account"} not found.`, 404);
  if (!g.linked) return fail(`Link calls to this ${w} first. The report reads its calls and its record.`, 409);
  if (!g.calls.length) return fail(`This ${w}'s calls have no transcripts yet.`, 409);
  const r = await writeResearchReport(createAdminClient(), { subject, id, companyId: row.companyId, actorId: ctx.userId, aiCompanyId: ctx.companyId, gathered: g });
  if (r === "writing") return fail("This report is already being written. It will show here when it's done.", 409, { writing: true });
  if (r === "suppressed") return fail("The coach isn't answering on this account right now.", 409);
  if (r === "unusable") return fail("The report didn't come back usable, so nothing was saved. Try again.", 502);
  if (r === "failed") return fail("The report couldn't be written or saved. Try again.", 500);
  return NextResponse.json({ report: r.report, createdAt: r.createdAt, stale: false, stored: r.stored });
}
