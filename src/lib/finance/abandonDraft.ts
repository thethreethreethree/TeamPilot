import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { finDbError, type DbError } from "@/lib/finance/dbErrorResponse";

/**
 * A finance document is created in two writes: the header, then its lines. When the lines fail, the header is a draft
 * with nothing on it. Before this (review 2026-12-17) the routes kept it and said "edit the draft" — but no route edits
 * a draft's lines, and the empty draft kept its number, so creating it again was refused as a duplicate. A dead end.
 *
 * Drafts are deletable by whoever may enter them (0128 bills, 0131 invoices, 0139 POs, 0143 credit notes), so the empty
 * draft is removed and the person is told why the lines were refused (finDbError's plain words). The delete is pinned
 * to status 'draft'. If it fails, that is logged and the draft's id is returned so it can be found.
 */
export async function abandonEmptyDraft(
  sb: SupabaseClient,
  args: { table: string; id: string; noun: string; label: string; lineError: DbError },
): Promise<NextResponse> {
  const why = await finDbError(args.lineError, 400, `${args.label} lines`).json().catch(() => ({}));
  const reason = typeof (why as { error?: unknown }).error === "string" ? ` ${(why as { error: string }).error}` : "";
  const { data, error } = await sb.from(args.table).delete().eq("id", args.id).eq("status", "draft").select("id");
  if (error || !data?.length) {
    console.error(`[${args.label}] empty draft ${args.id} not removed: ${error?.message ?? "no row"}`);
    return NextResponse.json(
      { error: `The ${args.noun}'s lines couldn't be saved, and the empty draft couldn't be removed.${reason}`, id: args.id },
      { status: 400 },
    );
  }
  return NextResponse.json({ error: `The ${args.noun}'s lines couldn't be saved, so it was not created.${reason}` }, { status: 400 });
}
