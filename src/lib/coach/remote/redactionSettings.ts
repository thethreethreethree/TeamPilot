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
    console.error("[redaction] a transcript line with no company: health details removed to be safe; the company's custom terms are NOT applied");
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
  // Stale, not gone: the next line reads the new list, but if that read fails the last list still applies.
  const t = termsCache.get(companyId);
  if (t) termsCache.set(companyId, { at: 0, terms: t.terms });
}

// ── Custom terms (0474; Gong C-SEC-15) ──────────────────────────────────────────────────────────────────────────
/** The company's custom redaction terms: the latest row of company_redaction_terms; none = no terms. Throws on a failed
 *  read (the settings screen says so). */
export async function redactionTerms(db: SupabaseClient, companyId: string): Promise<string[]> {
  const { data, error } = await db.from("company_redaction_terms").select("terms").eq("company_id", companyId).order("id", { ascending: false }).limit(1);
  if (error) throw new Error(`redaction terms: ${error.message}`);
  const t = (data?.[0] as { terms?: unknown } | undefined)?.terms;
  return Array.isArray(t) ? t.filter((x): x is string => typeof x === "string") : [];
}

// The last list each company's read returned. Kept past the minute on purpose: if a later read fails, the last known
// list still applies — terms can't be removed without knowing them, so a failed read must not drop to "none".
const termsCache = new Map<string, { at: number; terms: string[] }>();

/**
 * What a line being STORED for this company has removed (0404 + 0474): the health setting and the custom terms, both
 * required by transcriptTextForStorage. A failed health read removes health details (healthRedactionForStorage). A
 * failed terms read uses the last list read for this company; with none read yet it stores without terms and says so
 * in the log — loud, because a line kept with a term the company listed is the failure this exists to stop.
 *
 * strict (a caller that can retry, such as the door-pitch worker): with no list read yet, THROW instead of storing
 * without the terms, so the retry stores it redacted (review 2026-12-14).
 */
export async function redactionForStorage(
  db: SupabaseClient,
  companyId: string | null | undefined,
  opts: { strict?: boolean } = {},
): Promise<{ health: boolean; terms: string[] }> {
  const health = await healthRedactionForStorage(db, companyId);
  if (!companyId) return { health, terms: [] };
  const hit = termsCache.get(companyId);
  if (hit && Date.now() - hit.at < TTL_MS) return { health, terms: hit.terms };
  try {
    const terms = await redactionTerms(db, companyId);
    if (termsCache.size > 500) termsCache.clear();
    termsCache.set(companyId, { at: Date.now(), terms });
    return { health, terms };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (hit) {
      console.error(`[redaction] terms unreadable company=${companyId}: ${why}; using the last list read`);
      return { health, terms: hit.terms };
    }
    if (opts.strict) throw new Error(`redaction terms unreadable company=${companyId}: ${why}`);
    console.error(`[redaction] terms unreadable company=${companyId}: ${why}; NO list read yet — this line is stored without the company's custom terms`);
    return { health, terms: [] };
  }
}
