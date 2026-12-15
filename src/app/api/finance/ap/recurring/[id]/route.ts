import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { readBody } from "@/lib/api/validate";
import { finDbError, finNothingChanged } from "@/lib/finance/dbErrorResponse";

/**
 * POST /api/finance/ap/recurring/[id] —
 *   { action: "generate" }         — fin_generate_recurring_bill → a draft bill id.
 *   { action: "toggle", active }   — activate/deactivate the template.
 */
const BodySchema = z
  .object({ action: z.enum(["generate", "toggle"]), active: z.boolean().optional() })
  .strict();

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, BodySchema);
  if (body instanceof NextResponse) return body;

  if (body.action === "toggle") {
    const { data: changed, error } = await sb
      .from("fin_recurring_bills")
      .update({ is_active: body.active ?? true })
      .eq("id", id)
      .select("id");
    if (error) return finDbError(error, 400, "finance/ap/recurring/[id]");
    if (!changed?.length) return finNothingChanged();
    return NextResponse.json({ ok: true });
  }

  const { data, error } = await sb.rpc("fin_generate_recurring_bill", { p_template_id: id });
  if (error) {
    console.error("[ap/recurring/generate] failed:", error.message);
    return finDbError(error, 400, "finance/ap/recurring/[id]");
  }
  return NextResponse.json({ ok: true, billId: data });
}
