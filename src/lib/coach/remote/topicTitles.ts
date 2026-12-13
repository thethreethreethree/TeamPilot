/**
 * The company's own topic titles (0484; Gong gap C-CI-56). A manager renames an AI topic label; the newest row per label
 * is its title, and a null title is "back to the AI's label". The AI's label is kept and shown beside the title. Pure.
 */
export const labelKey = (label: string) => label.trim().toLowerCase();

export function currentTitles(rows: Array<{ id: number; ai_label: string; title: string | null }>): Map<string, string> {
  const newest = new Map<string, { id: number; title: string | null }>();
  for (const r of rows) {
    const k = labelKey(r.ai_label);
    const have = newest.get(k);
    if (!have || Number(r.id) > have.id) newest.set(k, { id: Number(r.id), title: r.title });
  }
  const out = new Map<string, string>();
  for (const [k, v] of newest) if (v.title && v.title.trim()) out.set(k, v.title.trim());
  return out;
}

/** A section as shown: the company's title when it has one, with the AI's label kept as `aiLabel`. */
export function withTitles<T extends { label: string }>(sections: T[], titles: Map<string, string>): Array<T & { aiLabel: string }> {
  return sections.map((s) => ({ ...s, aiLabel: s.label, label: titles.get(labelKey(s.label)) ?? s.label }));
}
