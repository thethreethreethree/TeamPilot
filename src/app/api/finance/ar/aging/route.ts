import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { isMissingRelationError } from "@/lib/coach/v5/migrationGuard";

/** GET /api/finance/ar/aging — AR aging buckets (30/60/90) via fin_ar_aging_summary (RLS-scoped). */
export async function GET() {
  if (!supabaseEnabled) return NextResponse.json({ aging: null });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data, error } = await sb.rpc("fin_ar_aging_summary");
  if (error) {
    // Only a finance schema not yet applied degrades to empty; a real failure is a 500, so the page shows its error
    // instead of "no data" (error-as-no-data, review 2026-12-14).
    if (isMissingRelationError(error) || error.code === "42883") return NextResponse.json({ aging: null });
    console.error("[ar/aging] failed:", error.message);
    return NextResponse.json({ error: "Couldn't load receivables aging." }, { status: 500 });
  }
  return NextResponse.json({ aging: data });
}
