import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * The event subjects of the meetings and huddles in scope, so an aggregate read of sales reviews can leave them out.
 *
 * WHY (2026-10-13). Before the sales-only guard (d76b48a3) the sales engines wrote 2 reviews on non-sales sessions
 * (a meeting and a huddle). The per-call routes stopped serving them (55b9a655); the rep's training page and the
 * manager's coach assessment read reviews ACROSS calls by actor, so they still counted those 2 (R1-aggregate-reads).
 *
 * "Non-sales" is exactly the kinds resolveCoachingMode (and so isSalesCall, src/lib/coach/v5/salesOnly.ts) treats as
 * not a sales call: meeting and huddle. Everything else, including a missing or unknown kind, stays a sales call.
 *
 * Returns null when the read fails, so the caller degrades honestly instead of counting what it should have left out.
 */
export const NON_SALES_KINDS = ["meeting", "huddle"] as const;
/** The PostgREST `not in` value for NON_SALES_KINDS: `.not("session_kind", "in", NON_SALES_IN)`. session_kind is not
 *  null (default 'sales', 0237), so the filter drops no sales call. */
export const NON_SALES_IN = `(${NON_SALES_KINDS.join(",")})`;

export async function nonSalesSubjects(
  admin: SupabaseClient,
  scope: { companyId: string } | { agentId: string },
): Promise<string[] | null> {
  // Only meetings that HAVE a sales review are returned (audit 2026-12-15). The list goes into a `not in` filter in the
  // request URL, and the full list of meetings broke it twice over as a company used Meeting Coach: one read stops at
  // 1000 rows, and ~290 subjects already pass the gateway's URL limit (measured 2026-12-10, paginate.ts IN_CHUNK), so
  // the coach assessment and the rep's training page would have gone to "degraded". Reviews on meetings stopped with
  // the sales-only guard, so this list stays as small as the reviews written before it (2 in production).
  try {
    const sessions = await fetchAllPaged<{ id: string }>(
      (from, to) => {
        const base = admin.from("coaching_sessions").select("id").in("session_kind", [...NON_SALES_KINDS]);
        return ("companyId" in scope ? base.eq("company_id", scope.companyId) : base.eq("agent_id", scope.agentId))
          .order("id", { ascending: true })
          .range(from, to);
      },
      { label: "non-sales sessions" },
    );
    const subjects = sessions.map((r) => `sales_session:${r.id}`);
    if (!subjects.length) return [];
    const reviewed = await fetchAllPagedIn<{ subject: string }>(
      subjects,
      (chunk, from, to) =>
        admin
          .from("events")
          .select("subject")
          // Both sales reviews (review 2026-12-15): the growth review route ran on meetings too, with no guard.
          .in("kind", ["coach.dissect_generated", "coach.sales_review_generated"])
          .in("subject", chunk)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "reviews on non-sales sessions" },
    );
    return [...new Set(reviewed.map((r) => r.subject))];
  } catch {
    return null;
  }
}

/**
 * The PostgREST list for `.not("subject", "in", list)`. Never empty: with no meetings to leave out it names a subject
 * no event can have, so the same filter applies in every case and no query is built two ways.
 */
export function subjectsNotIn(subjects: string[]): string {
  const list = subjects.length ? subjects : ["sales_session:none"];
  return `(${list.map((s) => `"${s}"`).join(",")})`;
}
