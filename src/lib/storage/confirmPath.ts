import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ASSETS_BUCKET, isMintedFilePath } from "./assets";

/**
 * The confirm step of a signed upload takes the storage path back from the client. That path is only acceptable if it
 * is one the sign step mints for this company (buildStoragePath's shape, isMintedFilePath) AND no stored record already
 * holds it — otherwise a caller could name a colleague's file or recording and have it attached, read or deleted
 * through the service role (outside reviews 2026-12-14). One rule for every confirm route.
 *   "ok"        — a fresh upload of this company;
 *   "refused"   — not a minted path, or someone else's object;
 *   "unchecked" — the record lookup failed: treat as a refusal the caller can retry (never as a pass).
 */
export async function checkConfirmPath(admin: SupabaseClient, companyId: string, storagePath: string): Promise<"ok" | "refused" | "unchecked"> {
  if (!isMintedFilePath(storagePath, companyId)) return "refused";
  const [files, docs, calls] = await Promise.all([
    admin.from("files").select("id").eq("company_id", companyId).eq("storage_path", storagePath).limit(1),
    admin.from("meeting_prep_documents").select("id").eq("company_id", companyId).eq("storage_path", storagePath).limit(1),
    admin.from("coaching_sessions").select("id").eq("company_id", companyId).eq("audio_asset_url", `${ASSETS_BUCKET}/${storagePath}`).limit(1),
  ]);
  if (files.error || docs.error || calls.error) {
    console.error(`[confirmPath] lookup failed company=${companyId}: ${(files.error ?? docs.error ?? calls.error)?.message}`);
    return "unchecked";
  }
  return (files.data ?? []).length || (docs.data ?? []).length || (calls.data ?? []).length ? "refused" : "ok";
}
