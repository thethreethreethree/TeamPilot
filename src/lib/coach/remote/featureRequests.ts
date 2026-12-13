/**
 * Feature requests from calls (0488; Gong gap C-CI-81). A person flags a customer's line as a feature request in their
 * own short words; the Market page lists them grouped, so product sees what customers keep asking for, each with the
 * moments behind it. Grouping is by the words as written (case and spaces ignored) — no AI merges two requests, so
 * nothing is counted together that a person didn't write the same way. Erased requests are counted, never shown. Pure.
 */
export const TITLE_MAX = 120;
export type RequestRow = { id: number; sessionId: string; seq: number; atMs: number | null; title: string; actorId: string; createdAt: string };
export type RequestGroup = { title: string; count: number; calls: number; latest: string; moments: Array<{ sessionId: string; seq: number; atMs: number | null; createdAt: string }> };

export const titleKey = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();

export function groupRequests(rows: RequestRow[]): { groups: RequestGroup[]; erased: number } {
  const groups = new Map<string, RequestGroup>();
  let erased = 0;
  for (const r of rows) {
    if (r.title === "[erased]") {
      erased += 1;
      continue;
    }
    const k = titleKey(r.title);
    const g = groups.get(k) ?? groups.set(k, { title: r.title.trim().replace(/\s+/g, " "), count: 0, calls: 0, latest: r.createdAt, moments: [] }).get(k)!;
    g.count += 1;
    if (r.createdAt > g.latest) g.latest = r.createdAt;
    g.moments.push({ sessionId: r.sessionId, seq: r.seq, atMs: r.atMs, createdAt: r.createdAt });
  }
  const out = [...groups.values()].map((g) => ({ ...g, calls: new Set(g.moments.map((m) => m.sessionId)).size, moments: g.moments.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 10) }));
  out.sort((a, b) => b.calls - a.calls || b.count - a.count || (a.latest < b.latest ? 1 : -1));
  return { groups: out, erased };
}
