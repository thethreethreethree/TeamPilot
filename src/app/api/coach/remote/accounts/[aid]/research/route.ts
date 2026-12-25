import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { researchGet, researchPost } from "@/lib/coach/remote/revenue/researchRoute";

export const maxDuration = 120;

/**
 * /api/coach/remote/accounts/:aid/research — the account's research report (C-AI-31 / C-AI-11). The handler is shared with the
 * other subject's route (researchRoute.ts); this file authenticates the caller and passes the caller's own client.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-research", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  return researchGet(req, db, ctx, "account", aid);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-research-run", windowMs: 60_000, max: 6 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  return researchPost(req, db, ctx, "account", aid);
}
