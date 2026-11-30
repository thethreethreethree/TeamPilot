/**
 * Stage-to-stage conversion (revenue Phase 13c; Gong F23.7): of the deals that reached each stage, how many went on
 * to a later stage, and how many were won — counted from each deal's own stage events (the append-only log), so it
 * needs nothing new stored. The order of stages is the company's stage list (0371) when it has one, else the order the
 * stages first appear. A deal that never reached a stage isn't in its row. Pure.
 */
export type StageEvent = { prospect_id: string; value: { status?: unknown; label?: unknown } | null; created_at: string };
export type ConversionRow = { stage: string; reached: number; wentOn: number; won: number; pct: number | null };

export function stageConversion(events: StageEvent[], stageList: Array<{ name: string; kind?: string }> | null): ConversionRow[] {
  const byDeal = new Map<string, Array<{ label: string | null; status: string; at: string }>>();
  for (const e of events) {
    const v = e.value ?? {};
    const status = v.status === "won" || v.status === "lost" ? String(v.status) : "open";
    const label = typeof v.label === "string" && v.label.trim() ? v.label.trim() : null;
    const list = byDeal.get(e.prospect_id) ?? [];
    list.push({ label, status, at: e.created_at });
    byDeal.set(e.prospect_id, list);
  }
  // Open stages in order: the company's list, else first appearance across deals.
  const order: string[] = [];
  if (stageList?.length) {
    for (const s of stageList) {
      const name = typeof s.name === "string" ? s.name.trim() : "";
      if (name && (s.kind ?? "open") === "open" && !order.some((o) => o.toLowerCase() === name.toLowerCase())) order.push(name);
    }
  } else {
    // Each stage at the earliest moment any deal reached it (not whichever event happened to be read first).
    const firsts = new Map<string, { label: string; at: string }>();
    for (const evs of byDeal.values()) for (const e of evs) {
      if (e.status !== "open" || !e.label) continue;
      const k = e.label.toLowerCase();
      const had = firsts.get(k);
      if (!had || e.at < had.at) firsts.set(k, { label: had?.label ?? e.label, at: e.at });
    }
    [...firsts.values()].sort((a, b) => a.at.localeCompare(b.at)).forEach((f) => order.push(f.label));
  }
  const index = new Map(order.map((s, i) => [s.toLowerCase(), i]));
  return order.map((stage, i) => {
    let reached = 0;
    let wentOn = 0;
    let won = 0;
    for (const evs of byDeal.values()) {
      const sorted = [...evs].sort((a, b) => a.at.localeCompare(b.at));
      const first = sorted.findIndex((e) => e.status === "open" && e.label && index.get(e.label.toLowerCase()) === i);
      if (first < 0) continue;
      reached += 1;
      const later = sorted.slice(first + 1);
      if (later.some((e) => e.status === "won" || (e.status === "open" && e.label && (index.get(e.label.toLowerCase()) ?? -1) > i))) wentOn += 1;
      if (later.some((e) => e.status === "won")) won += 1;
    }
    return { stage, reached, wentOn, won, pct: reached ? Math.round((wentOn / reached) * 100) : null };
  }).filter((r) => r.reached > 0);
}
