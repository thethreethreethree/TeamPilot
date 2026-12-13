/**
 * Whitespace on an account (Gong gap C-ACCT-22). THE RULE, stated so it can be checked:
 *   · the catalog is the product lines the company itself uses on deals (0463, its own words) — the deals the reader
 *     can see; nobody types a product list twice, and a line nobody has sold is not invented;
 *   · for one account, each line in the catalog is: Bought (a won deal), Open (an open deal), Tried (only lost deals),
 *     or Not yet offered (no deal on this account at all) — the whitespace;
 *   · a line counts once, by its best state (bought over open over tried); spelling is matched ignoring case.
 * Deals with no product line are counted separately, so "nothing offered" never hides deals that just weren't labelled.
 */
export type Whitespace = { bought: string[]; open: string[]; tried: string[]; untried: string[]; unlabelled: number; catalog: number };

type D = { status: string; productLine?: string | null };
const RANK = { won: 3, open: 2, lost: 1 } as const;

export function whitespace(accountDeals: D[], allDeals: D[]): Whitespace {
  const name = new Map<string, string>();
  for (const d of allDeals) {
    const v = d.productLine?.trim();
    if (v && !name.has(v.toLowerCase())) name.set(v.toLowerCase(), v);
  }
  const best = new Map<string, number>();
  let unlabelled = 0;
  for (const d of accountDeals) {
    const v = d.productLine?.trim().toLowerCase();
    const r = RANK[d.status as keyof typeof RANK] ?? 0;
    if (!v) {
      unlabelled += 1;
      continue;
    }
    if (!name.has(v)) name.set(v, d.productLine!.trim());
    if (r > (best.get(v) ?? 0)) best.set(v, r);
  }
  const sorted = (keys: string[]) => keys.map((k) => name.get(k)!).sort((a, b) => a.localeCompare(b));
  const keys = [...name.keys()];
  return {
    bought: sorted(keys.filter((k) => best.get(k) === RANK.won)),
    open: sorted(keys.filter((k) => best.get(k) === RANK.open)),
    tried: sorted(keys.filter((k) => best.get(k) === RANK.lost)),
    untried: sorted(keys.filter((k) => !best.has(k))),
    unlabelled,
    catalog: keys.length,
  };
}
