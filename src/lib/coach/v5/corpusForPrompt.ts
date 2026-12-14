import { getCurrentSalesCorpus } from "@/lib/data/salesCoach";

/**
 * The company's playbook (or product knowledge) for an AI prompt, or null when it could not be read.
 *
 * Every coach engine treats the corpus as optional: with none, the prompt runs on the rubric and general sales
 * practice, which is also what a company that never wrote a playbook gets. That fallback stays. What changes is
 * that a FAILED read used to be `.catch(() => null)` at 24 call sites, so a role-play, a score or a review built
 * without the company's playbook left no trace of why (review 2026-12-15). This logs the reason, then returns the
 * same null.
 */
export async function corpusForPrompt(
  where: string,
  companyId: string,
  kind: "methodology" | "product" = "methodology"
): Promise<Awaited<ReturnType<typeof getCurrentSalesCorpus>>> {
  try {
    return await getCurrentSalesCorpus(companyId, kind);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(`[${where}] ${kind} corpus not loaded; the prompt runs without it: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
