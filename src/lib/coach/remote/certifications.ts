/**
 * Certifications (Gong gap C-ENAB-25: a record of a validated skill). A rep is certified on a practice scenario by the
 * first attempt that PASSED it — the pass verdict recorded with the attempt at the time (training_attempts.passed,
 * scored by the server against the scenario's own pass mark), consumed here and never re-derived from the score (§2.2).
 * Attempts can't be edited or deleted (0282 rules), so a certification, once earned, stays on the record. A scenario
 * with no pass mark certifies nothing: there was no bar to clear. Pure.
 */
export type CertAttempt = { score: number; passed: boolean | null; applied?: boolean; createdAt: string };
export type CertAssignment = {
  id: string;
  repId?: string;
  repName?: string | null;
  scenario: { title: string; difficulty?: string; pass_score: number | null } | null;
  attempts?: CertAttempt[];
};
export type Certification = { assignmentId: string; repId: string | null; repName: string | null; title: string; difficulty: string | null; score: number; passScore: number; certifiedAt: string };

export function certificationsOf(list: CertAssignment[]): Certification[] {
  const out: Certification[] = [];
  for (const a of list) {
    if (!a.scenario || a.scenario.pass_score === null) continue;
    const first = [...(a.attempts ?? [])].sort((x, y) => x.createdAt.localeCompare(y.createdAt)).find((t) => t.passed === true && t.applied !== false); // a practice that never reached the skill certifies nothing (2026-12-21)
    if (!first) continue;
    out.push({ assignmentId: a.id, repId: a.repId ?? null, repName: a.repName ?? null, title: a.scenario.title, difficulty: a.scenario.difficulty ?? null, score: first.score, passScore: a.scenario.pass_score, certifiedAt: first.createdAt });
  }
  return out.sort((x, y) => y.certifiedAt.localeCompare(x.certifiedAt));
}

/** Per rep, newest certification first; reps with none are not listed. */
export function certifiedByRep(certs: Certification[]): Array<{ repId: string | null; repName: string | null; certs: Certification[] }> {
  const by = new Map<string, { repId: string | null; repName: string | null; certs: Certification[] }>();
  for (const c of certs) {
    const k = c.repId ?? `name:${c.repName ?? ""}`;
    const g = by.get(k) ?? { repId: c.repId, repName: c.repName, certs: [] };
    g.certs.push(c);
    by.set(k, g);
  }
  return [...by.values()].sort((a, b) => b.certs.length - a.certs.length || (a.repName ?? "").localeCompare(b.repName ?? ""));
}

/** The stored level in words. */
export const LEVEL_WORD: Record<string, string> = { easy: "Easy", intermediate: "Normal", advanced: "Hard" };
