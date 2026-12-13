import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { labelKey } from "@/lib/coach/remote/topicTitles";

/**
 * POST /api/coach/remote/topic-titles { aiLabel, title | null } → { ok } — Gong gap C-CI-56 (0484): a manager gives an AI
 * topic label the company's own title, or (null) returns it to the AI's label. Appended as the caller; 0484's insert
 * policy (a Sales Coach manager of the company, as themselves) is the gate, mapped to a 403 — never re-derived (§2.2).
 */
const Body = z.object({
  aiLabel: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(40).nullable(),
});

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "topic-titles-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("topic_titles").insert({ company_id: ctx.companyId, ai_label: labelKey(body.aiLabel), title: body.title, created_by: ctx.userId });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager can rename topics." }, { status: 403 });
    console.error(`[topic-titles] save failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save that title." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
