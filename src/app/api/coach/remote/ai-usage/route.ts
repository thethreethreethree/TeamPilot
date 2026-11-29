import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { engineLabel } from "@/lib/llm/engineLabels";

/**
 * GET /api/coach/remote/ai-usage?months=3|6|12 — the company's AI use by month and feature (RSS Phase 12, 0403; Gong
 * F28.1). Company admins only. → { months: [{ month, calls, inputTokens, outputTokens, audioMinutes, features: [...] }],
 * from }. Units only: no prices, credits or limits (the founder's pricing decision). Summed in the database.
 */
type Row = { month: string; engine: string; calls: number | string; input_tokens: number | string; output_tokens: number | string; audio_seconds: number | string };
const MONTHS = new Set([3, 6, 12]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "ai-usage-read", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can see AI usage." }, { status: 403 });
  const asked = Number(req.nextUrl.searchParams.get("months") ?? 3);
  const months = MONTHS.has(asked) ? asked : 3;
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const admin = createAdminClient();
  const read = await fetchAllPagedResult<Row>((start, end) => admin.rpc("rss_ai_usage_by_month", { p_company: ctx.companyId, p_from: since.toISOString() }).range(start, end));
  if (read.error) {
    console.error(`[ai-usage] read failed company=${ctx.companyId}: ${read.error.message}`);
    return NextResponse.json({ error: "Couldn't load AI usage." }, { status: 500 });
  }
  const byMonth = new Map<string, { month: string; calls: number; inputTokens: number; outputTokens: number; audioMinutes: number; features: Array<{ engine: string; label: string; calls: number; inputTokens: number; outputTokens: number; audioMinutes: number }> }>();
  for (const r of read.data ?? []) {
    const key = String(r.month).slice(0, 7);
    const m = byMonth.get(key) ?? { month: key, calls: 0, inputTokens: 0, outputTokens: 0, audioMinutes: 0, features: [] };
    const f = { engine: r.engine, label: engineLabel(r.engine), calls: Number(r.calls) || 0, inputTokens: Number(r.input_tokens) || 0, outputTokens: Number(r.output_tokens) || 0, audioMinutes: Math.round(((Number(r.audio_seconds) || 0) / 60) * 10) / 10 };
    m.features.push(f);
    m.calls += f.calls;
    m.inputTokens += f.inputTokens;
    m.outputTokens += f.outputTokens;
    m.audioMinutes = Math.round((m.audioMinutes + f.audioMinutes) * 10) / 10;
    byMonth.set(key, m);
  }
  return NextResponse.json({ from: since.toISOString().slice(0, 10), months: [...byMonth.values()].sort((a, b) => (a.month < b.month ? 1 : -1)) });
}
