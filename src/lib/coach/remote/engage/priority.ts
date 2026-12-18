/**
 * "Most important first" for Engage steps (gap C-ENG-11; Gong ranks to-dos by buying signals and revenue impact).
 * Rules, not a model score, so a rep can see why a step is where it is (a number nobody can check is
 * the confident-answer trap the constitution warns of):
 *   1. the customer replied in the last REPLY_DAYS days (a buying signal logged on the deal) — newest reply first;
 *   2. then the bigger deal (a deal with no amount after any with one);
 *   3. then the step overdue longest; ties keep the due order.
 * Each step carries the reasons that placed it. Pure; the input is never changed.
 */
export const REPLY_DAYS = 7;
const DAY = 86_400_000;

export type Rankable = { enrolmentId: string; dueAt: string | null; overdue: boolean; dealAmount?: number | null; dealLastReplyAt?: string | null };

export function priorityReasons(i: Rankable, now: number, money: (n: number) => string): string[] {
  const out: string[] = [];
  const reply = recentReply(i, now);
  if (reply !== null) out.push(reply === 0 ? "They replied today" : `They replied ${reply} day${reply === 1 ? "" : "s"} ago`);
  if (i.dealAmount != null && i.dealAmount > 0) out.push(`Deal ${money(i.dealAmount)}`);
  const late = overdueDays(i, now);
  if (late > 0) out.push(`${late} day${late === 1 ? "" : "s"} overdue`);
  return out;
}

/** Whole days since the deal's last reply, when within REPLY_DAYS; else null. */
function recentReply(i: Rankable, now: number): number | null {
  const t = i.dealLastReplyAt ? Date.parse(i.dealLastReplyAt) : NaN;
  if (!Number.isFinite(t) || t > now) return null;
  const d = Math.floor((now - t) / DAY);
  return d <= REPLY_DAYS ? d : null;
}
const overdueDays = (i: Rankable, now: number) => {
  const t = i.dueAt ? Date.parse(i.dueAt) : NaN;
  return i.overdue && Number.isFinite(t) && t < now ? Math.floor((now - t) / DAY) : 0;
};

export function rankSteps<T extends Rankable>(items: T[], now: number): T[] {
  const key = (i: T) => {
    const t = i.dealLastReplyAt ? Date.parse(i.dealLastReplyAt) : NaN;
    return { reply: recentReply(i, now) !== null ? t : -Infinity, amount: i.dealAmount != null && i.dealAmount > 0 ? i.dealAmount : -Infinity, late: overdueDays(i, now) };
  };
  return items
    .map((i, n) => ({ i, n, k: key(i) }))
    .sort((a, b) => b.k.reply - a.k.reply || b.k.amount - a.k.amount || b.k.late - a.k.late || a.n - b.n)
    .map((x) => x.i);
}

/**
 * C-ENG-10 (Gong "to-dos by account / pipeline"): the due steps grouped by their deal — each group in due-time order,
 * groups ordered by their soonest step (a step with no time last), so one deal's steps are done together. Pure.
 */
export function groupByDeal<T extends { prospectId: string; dealName: string | null; dueAt: string | null }>(steps: T[]): Array<{ prospectId: string; dealName: string | null; steps: T[] }> {
  const byDeal = new Map<string, { prospectId: string; dealName: string | null; steps: T[] }>();
  for (const s of steps) {
    const g = byDeal.get(s.prospectId) ?? { prospectId: s.prospectId, dealName: s.dealName, steps: [] };
    g.steps.push(s);
    byDeal.set(s.prospectId, g);
  }
  const key = (s: T) => s.dueAt ?? "9";
  const groups = [...byDeal.values()];
  for (const g of groups) g.steps.sort((a, b) => key(a).localeCompare(key(b)));
  return groups.sort((a, b) => key(a.steps[0]!).localeCompare(key(b.steps[0]!)) || (a.dealName ?? "").localeCompare(b.dealName ?? ""));
}

/**
 * C-ENG-10 (Gong "Your to-dos: Accounts"): the due steps grouped by their deal's account, the account due soonest first,
 * each account's steps by due time. Steps on a deal with no account come last, together. Pure.
 */
export function groupByAccount<T extends { accountId?: string | null; accountName?: string | null; dueAt: string | null }>(steps: T[]): Array<{ accountId: string | null; accountName: string | null; steps: T[] }> {
  const byAccount = new Map<string, { accountId: string | null; accountName: string | null; steps: T[] }>();
  for (const s of steps) {
    const k = s.accountId ?? "";
    const g = byAccount.get(k) ?? { accountId: s.accountId ?? null, accountName: s.accountName ?? null, steps: [] };
    g.steps.push(s);
    byAccount.set(k, g);
  }
  const key = (s: T) => s.dueAt ?? "9";
  const groups = [...byAccount.values()];
  for (const g of groups) g.steps.sort((a, b) => key(a).localeCompare(key(b)));
  return groups.sort(
    (a, b) => Number(a.accountId === null) - Number(b.accountId === null) || key(a.steps[0]!).localeCompare(key(b.steps[0]!)) || (a.accountName ?? "").localeCompare(b.accountName ?? ""),
  );
}
