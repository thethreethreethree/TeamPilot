/**
 * Which agents the nightly KPI job refreshes this run (review 2026-12-14).
 *
 * Agents with no 'current' snapshot come first, then the stalest; agent_id breaks ties so a run is deterministic.
 * Taking the first N by agent_id alone recomputed the same N every night and never reached anyone after them.
 */
export function latestRunByAgent(rows: { agent_id: string; computed_at: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const prev = out.get(r.agent_id);
    if (!prev || r.computed_at > prev) out.set(r.agent_id, r.computed_at);
  }
  return out;
}

export function pickAgentBatch(agentIds: string[], lastRun: Map<string, string>, size: number): string[] {
  return [...agentIds]
    .sort((a, b) => {
      const ra = lastRun.get(a);
      const rb = lastRun.get(b);
      if (ra !== rb) {
        if (ra === undefined) return -1;
        if (rb === undefined) return 1;
        return ra < rb ? -1 : 1;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    })
    .slice(0, size);
}
