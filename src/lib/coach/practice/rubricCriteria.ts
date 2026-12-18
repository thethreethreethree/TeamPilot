import type { SupabaseClient } from "@supabase/supabase-js";
import { elementInAnyRubric } from "@/lib/coach/pitchScore/rubricRegistry";

/**
 * C-ENAB-17 (Gong AI Trainer: "4/5, scored by AI, 1. Delivered a natural-sounding opening ..."): a practice of an
 * assigned scenario is also graded item by item on the rubric items the manager tagged the scenario with (0326,
 * training_scenario_elements_current). The items are the same ones a real call is scored on, with the same "what
 * counts", so practice and calls are judged by one rule.
 *
 * The grade per item is hit / partial / missed with the rep's own words as evidence. An item the reply leaves out is
 * "not graded", never guessed (§3.4): the screen shows it as such.
 */
export type Criterion = { id: string; label: string; whatCounts: string };
export type CriterionGrade = { id: string; label: string; grade: "hit" | "partial" | "missed" | "not_graded"; evidence: string };

/** At most this many items are graded on one practice: a scenario trains a few things, not the whole rubric. */
export const MAX_CRITERIA = 8;

/** The scenario's current rubric items, in rubric order of tagging. A failed read throws (the route answers 500). */
export async function scenarioCriteria(admin: SupabaseClient, companyId: string, scenarioId: string): Promise<Criterion[]> {
  const { data, error } = await admin
    .from("training_scenario_elements_current")
    .select("element_id")
    .eq("company_id", companyId)
    .eq("scenario_id", scenarioId);
  if (error) throw new Error(`[practice] scenario rubric items read failed: ${error.message}`);
  const out: Criterion[] = [];
  const seen = new Set<string>();
  for (const r of (data ?? []) as Array<{ element_id: string }>) {
    const id = String(r.element_id);
    const d = elementInAnyRubric(id);
    // A retired item (no rubric knows it) can't be graded against a rule that no longer exists.
    if (!d || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label: d.label, whatCounts: d.whatCounts });
  }
  return out.slice(0, MAX_CRITERIA);
}

/** The prompt section asking for one grade per item. Empty when the scenario has no items. */
export function criteriaPromptBlock(criteria: Criterion[]): string {
  if (!criteria.length) return "";
  const list = criteria.map((c, i) => `${i + 1}. id "${c.id}": ${c.label}. What counts: ${c.whatCounts}`).join("\n");
  return `\n\nALSO grade the rep on each of these rubric items, the same items their real calls are scored on:\n${list}\n\nAdd to the JSON: "criteria": [{ "id": "<the item's id>", "grade": "hit" | "partial" | "missed", "evidence": "<the rep's own words that earned it, or empty when missed>" }], one entry per item above. Grade only from what the rep actually said; an item they never reached is "missed".`;
}

/** The grades from the reply, one per criterion in the criteria's order. Unknown ids and bad grades are dropped. */
export function parseCriteria(raw: unknown, criteria: Criterion[]): CriterionGrade[] {
  const got = new Map<string, { grade: CriterionGrade["grade"]; evidence: string }>();
  if (Array.isArray(raw)) {
    for (const x of raw) {
      if (!x || typeof x !== "object") continue;
      const o = x as Record<string, unknown>;
      const id = typeof o.id === "string" ? o.id : "";
      const grade = o.grade;
      if (!id || got.has(id) || (grade !== "hit" && grade !== "partial" && grade !== "missed")) continue;
      const evidence = typeof o.evidence === "string" ? o.evidence.trim().slice(0, 300) : "";
      got.set(id, { grade, evidence: grade === "missed" ? "" : evidence });
    }
  }
  return criteria.map((c) => ({ id: c.id, label: c.label, ...(got.get(c.id) ?? { grade: "not_graded" as const, evidence: "" }) }));
}

/** What an attempt keeps of its item grades (0549): the grade only, never the rep's quoted words (the row is append-only). */
export type StoredCriterion = { id: string; label: string; grade: CriterionGrade["grade"] };

/** The grades to store with an attempt, or null when the practice had no items. */
export function criteriaToStore(grades: CriterionGrade[] | undefined): StoredCriterion[] | null {
  if (!grades || grades.length === 0) return null;
  return grades.slice(0, MAX_CRITERIA).map((g) => ({ id: g.id, label: g.label, grade: g.grade }));
}

/** A stored criteria value read back: anything malformed is dropped, never shown as a grade it is not. */
export function readStoredCriteria(raw: unknown): StoredCriterion[] | null {
  if (!Array.isArray(raw)) return null;
  const out: StoredCriterion[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const g = o.grade;
    if (typeof o.id !== "string" || typeof o.label !== "string") continue;
    if (g !== "hit" && g !== "partial" && g !== "missed" && g !== "not_graded") continue;
    out.push({ id: o.id, label: o.label, grade: g });
  }
  return out.length ? out : null;
}
