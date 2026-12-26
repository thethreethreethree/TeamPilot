/**
 * C-DEAL-69 (0603, 2026-12-26): collateral added to an email on a deal as a link that counts its opens. Shared by the
 * deal's collateral route and the panel that shows it.
 */

/** One piece of collateral on a deal, as the panel shows it. `by` is "you", a teammate's name, or "a teammate". */
export type SentCollateral = {
  id: string;
  name: string;
  addedAt: string;
  byId: string | null;
  by: string;
  opens: number;
  firstOpen: string | null;
  lastOpen: string | null;
};

/** Each link's opens counted, with its first and last open; links keep the order they were given in. */
export function summarizeOpens(
  links: ReadonlyArray<{ id: string; name: string; created_by: string | null; created_at: string }>,
  opens: ReadonlyArray<{ link_id: string; opened_at: string }>,
): SentCollateral[] {
  const by = new Map<string, { n: number; first: string | null; last: string | null }>();
  for (const o of opens) {
    const k = String(o.link_id);
    const s = by.get(k) ?? { n: 0, first: null, last: null };
    s.n += 1;
    const t = Date.parse(o.opened_at);
    if (Number.isFinite(t)) {
      if (s.first === null || t < Date.parse(s.first)) s.first = o.opened_at;
      if (s.last === null || t > Date.parse(s.last)) s.last = o.opened_at;
    }
    by.set(k, s);
  }
  return links.map((l) => {
    const s = by.get(String(l.id));
    return { id: String(l.id), name: l.name, addedAt: l.created_at, byId: l.created_by, by: "a teammate", opens: s?.n ?? 0, firstOpen: s?.first ?? null, lastOpen: s?.last ?? null };
  });
}

/** What the panel says about a link's opens, in words. */
export function opensLine(l: Pick<SentCollateral, "opens">): string {
  if (l.opens === 0) return "Not opened yet";
  return l.opens === 1 ? "Opened once" : `Opened ${l.opens} times`;
}
