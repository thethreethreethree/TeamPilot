/**
 * A written takeaway for each manager in the coaching table (Gong gap C-ENAB-05, e.g. "great at listening, should give
 * more feedback"). THE RULE, stated so it can be checked — it reads the table's own numbers, nothing else:
 *   · compared with the middle (median) of the managers in the table; at least MIN_MANAGERS of them, or nothing is said;
 *   · a STRENGTH is feedback given or calls listened at least 1.5× the middle (and at least 2 more), or a typical response
 *     at most two thirds of the middle;
 *   · a GAP is feedback given or calls listened at most half the middle (the middle at least 2), or a typical response at
 *     least 1.5× the middle;
 *   · when someone listens a lot but gives little feedback, the takeaway says so in one line — the pattern the numbers
 *     show, not a judgement of the person.
 * Nothing when there is no strength or gap: an average record needs no callout.
 */
export const MIN_MANAGERS = 3;

export type CoachRow = { id: string; feedback: number; listened: number; responseHours: number | null };
export type Insight = { strengths: string[]; gaps: string[]; line: string } | null;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${Math.round(h * 10) / 10} h`);

export function coachingInsights(rows: CoachRow[]): Map<string, Insight> {
  const out = new Map<string, Insight>();
  if (rows.length < MIN_MANAGERS) return out;
  const mf = median(rows.map((r) => r.feedback));
  const ml = median(rows.map((r) => r.listened));
  const answered = rows.map((r) => r.responseHours).filter((h): h is number => h !== null);
  const mh = answered.length >= MIN_MANAGERS ? median(answered) : null;
  for (const r of rows) {
    const strengths: string[] = [];
    const gaps: string[] = [];
    if (r.listened >= ml * 1.5 && r.listened >= ml + 2) strengths.push(`listens to more calls than most (${r.listened}; middle ${ml})`);
    if (r.feedback >= mf * 1.5 && r.feedback >= mf + 2) strengths.push(`gives more feedback than most (${r.feedback}; middle ${mf})`);
    if (mh !== null && r.responseHours !== null && mh > 0 && r.responseHours <= (mh * 2) / 3) strengths.push(`answers requests faster than most (${hrs(r.responseHours)}; middle ${hrs(mh)})`);
    if (ml >= 2 && r.listened <= ml / 2) gaps.push(`listens to fewer calls than most (${r.listened}; middle ${ml})`);
    if (mf >= 2 && r.feedback <= mf / 2) gaps.push(`gives less feedback than most (${r.feedback}; middle ${mf})`);
    if (mh !== null && r.responseHours !== null && r.responseHours >= mh * 1.5) gaps.push(`answers requests slower than most (${hrs(r.responseHours)}; middle ${hrs(mh)})`);
    if (!strengths.length && !gaps.length) {
      out.set(r.id, null);
      continue;
    }
    const listensLittleFeedback = strengths.some((s) => s.startsWith("listens")) && gaps.some((g) => g.startsWith("gives less"));
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    const line = listensLittleFeedback
      ? `Listens to many calls but gives little feedback on them — turning those listens into feedback is the next step.`
      : [strengths.length ? `${cap(strengths.join(", and "))}.` : "", gaps.length ? `${cap(gaps.join(", and "))}.` : ""].filter(Boolean).join(" ");
    out.set(r.id, { strengths, gaps, line });
  }
  return out;
}
