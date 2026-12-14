import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getCurrentSalesCorpus,
  appendSalesCorpusVersion,
} from "@/lib/data/salesCoach";
import { readBody } from "@/lib/api/validate";
import { capCorpus } from "@/lib/llm/corpusBudget";

/**
 * Sales Coach → editable PRODUCT / brand details (migration 0078).
 *
 * The company's product knowledge — what the rep is selling — stored as the
 * 'product' kind in the same append-only corpus store as the methodology
 * (§A21: reuses the corpus data layer; §3.1: each save appends a version).
 * It feeds Prep Time + product-aware coaching (wired in a later build).
 *
 * GET  → the company's current product details (or empty) + who/when saved.
 * POST → append a new product version (immutable).
 * Manager-gated, mirroring the methodology corpus route.
 */
async function resolve() {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return { ok: false as const, status: 401 as const };
  const { data: profileRow, error: profileRowErr } = await sb
    .from("profiles")
    .select("role, company_id, sales_coach_role, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/product] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
  const role = (profile?.role as string | null) ?? null;
  const isManager = isSalesCoachManager({
    role,
    sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
    company_id: null,
  });
  return {
    ok: true as const,
    userId: auth.user.id,
    companyId: (profile?.company_id as string | null) ?? null,
    isManager,
  };
}

export async function GET() {
  const ctx = await resolve();
  if (!ctx.ok) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  if (!ctx.companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }
  if (!ctx.isManager) {
    return NextResponse.json(
      { error: "Product details are managed by admins." },
      { status: 403 }
    );
  }

  let corpus: Awaited<ReturnType<typeof getCurrentSalesCorpus>>;
  try {
    corpus = await getCurrentSalesCorpus(ctx.companyId, "product");
  } catch (e) {
    console.error("[corpus GET] read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load the product details right now. Try again." }, { status: 500 });
  }

  let updatedByName: string | null = null;
  if (corpus?.createdById) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", corpus.createdById)
      .maybeSingle();
    updatedByName = (data?.full_name as string | null) ?? null;
  }

  return NextResponse.json({
    content: corpus?.content ?? "",
    isSet: !!corpus,
    updatedAt: corpus?.createdAt ?? null,
    updatedByName,
  });
}

const Body = z.object({
  content: z.string().trim().min(1).max(100000),
});

export async function POST(req: NextRequest) {
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const ctx = await resolve();
  if (!ctx.ok) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  if (!ctx.companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }
  if (!ctx.isManager) {
    return NextResponse.json(
      { error: "Only an admin can edit the product details." },
      { status: 403 }
    );
  }

  // Cap to the shared corpus budget (INV22 / §3.4) — same reason as the methodology corpus: a stored corpus
  // large enough to starve the reasoning model's output produces empty AI. Report truncation honestly.
  const capped = capCorpus(body.content);
  const ok = await appendSalesCorpusVersion({
    companyId: ctx.companyId,
    content: capped.content,
    createdBy: ctx.userId,
    kind: "product",
  });
  if (!ok) {
    return NextResponse.json({ error: "Couldn't save." }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    ...(capped.truncated
      ? { truncated: true, originalChars: capped.originalChars, storedChars: capped.content.length }
      : {}),
  });
}
