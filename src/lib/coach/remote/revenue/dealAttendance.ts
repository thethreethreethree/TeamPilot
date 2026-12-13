/**
 * Who was on which of a deal's calls (Gong "people timeline"; gap C-DEAL-73). For each contact on the deal: a mark per
 * deal call, oldest first — true when someone linked them to it ("Who was this?", call_contacts) — how many calls that
 * is, and when they were last on one. Only the deal's calls the reader can see are counted, so "on 2 of 5" is out of
 * the calls on their screen. Pure.
 */
export type Attendance = { on: number; of: number; last: string | null; marks: Array<{ sessionId: string; at: string; on: boolean }> };

export function dealAttendance(contactIds: string[], calls: Array<{ id: string; startedAt: string }>, links: Array<{ contactId: string; sessionId: string }>): Record<string, Attendance> {
  const ordered = [...calls].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const onCall = new Set(links.map((l) => `${l.contactId}|${l.sessionId}`));
  const out: Record<string, Attendance> = {};
  for (const c of contactIds) {
    const marks = ordered.map((s) => ({ sessionId: s.id, at: s.startedAt, on: onCall.has(`${c}|${s.id}`) }));
    const attended = marks.filter((m) => m.on);
    out[c] = { on: attended.length, of: marks.length, last: attended.at(-1)?.at ?? null, marks };
  }
  return out;
}
