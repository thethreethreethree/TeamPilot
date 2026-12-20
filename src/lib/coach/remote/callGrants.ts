import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * Per-call access grants (0336; Gong ledger F3.8; founder picker "Admin grants, logged"). A grant is active while it has
 * no revocation. Every read is pinned to the company. These are the ONLY answer to "may this person open this call
 * through a grant" — the shared-call route and the grants panel both ask here (§2.2).
 */
export type Grant = { id: string; sessionId: string; granteeId: string; grantedBy: string; reason: string; createdAt: string; active: boolean };

export async function grantsForCall(admin: SupabaseClient, companyId: string, sessionId: string): Promise<Grant[]> {
  // Every grant and revocation, paged and chunked (review 2026-12-20): a share, revoke, share again adds a row each time,
  // and an unpaged read past 1000 (or one .in() of every grant ever made) could miss the grant that is active now.
  const { data: rows, error } = await fetchAllPagedResult<{ id: string; session_id: string; grantee_id: string; granted_by: string; reason: string; created_at: string }>(
    (f, t) =>
      admin
        .from("call_access_grants")
        .select("id, session_id, grantee_id, granted_by, reason, created_at")
        .eq("company_id", companyId)
        .eq("session_id", sessionId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(f, t),
    { label: "call grants", maxRows: 100_000 },
  );
  if (error) throw new Error(`grants read failed: ${error.message}`);
  const list = rows ?? [];
  if (!list.length) return [];
  const { data: revs, error: rErr } = await fetchAllPagedInResult<{ grant_id: string }>(
    list.map((g) => String(g.id)),
    (chunk, f, t) => admin.from("call_access_revocations").select("grant_id, id").eq("company_id", companyId).in("grant_id", chunk).order("id", { ascending: true }).range(f, t),
    { label: "call grant revocations" },
  );
  if (rErr) throw new Error(`revocations read failed: ${rErr.message}`);
  const revoked = new Set(((revs ?? []) as Array<{ grant_id: string }>).map((r) => String(r.grant_id)));
  return list.map((g) => ({
    id: String(g.id),
    sessionId: String(g.session_id),
    granteeId: String(g.grantee_id),
    grantedBy: String(g.granted_by),
    reason: g.reason,
    createdAt: g.created_at,
    active: !revoked.has(String(g.id)),
  }));
}

/** The viewer's active grant on this call, or null. Throws on a failed read (never "no grant" on an error). */
export async function activeGrant(admin: SupabaseClient, companyId: string, sessionId: string, viewerId: string): Promise<Grant | null> {
  return (await grantsForCall(admin, companyId, sessionId)).find((g) => g.active && g.granteeId === viewerId) ?? null;
}
