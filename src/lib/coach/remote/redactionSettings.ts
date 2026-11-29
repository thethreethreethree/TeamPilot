import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A company's health-detail redaction setting (RSS Phase 13, 0404; Gong F33.4): the latest row of
 * company_redaction_settings; none = off. Read by every transcript writer, so it is cached a minute per company (a
 * live call stores a line every few seconds). Only an answer is cached.
 */
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; on: boolean }>();

/** The setting. Throws on a failed read (the settings screen says so). */
export async function healthRedactionOn(db: SupabaseClient, companyId: string): Promise<boolean> {
  const { data, error } = await db.from("company_redaction_settings").select("health_details").eq("company_id", companyId).order("id", { ascending: false }).limit(1);
  if (error) throw new Error(`redaction setting: ${error.message}`);
  return (data?.[0] as { health_details?: boolean } | undefined)?.health_details === true;
}

/**
 * Whether a line being STORED for this company gets health details removed. A failed read redacts (logged): text
 * can't be restored either way, and keeping details a company asked to remove is the worse failure (plan Phase 13).
 * No company known → the same.
 */
export async function healthRedactionForStorage(db: SupabaseClient, companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) {
    console.error("[redaction] a transcript line with no company: health details removed to be safe");
    return true;
  }
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
  try {
    const on = await healthRedactionOn(db, companyId);
    if (cache.size > 500) cache.clear();
    cache.set(companyId, { at: Date.now(), on });
    return on;
  } catch (e) {
    console.error(`[redaction] setting unreadable company=${companyId}: ${e instanceof Error ? e.message : String(e)}; health details removed to be safe`);
    return true;
  }
}

/** For the settings route: after a change, the next line reads the new setting. */
export function forgetRedactionSetting(companyId: string) {
  cache.delete(companyId);
}
