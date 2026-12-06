/**
 * The call brief on the phone (Gong F30.7 "listen to calls with AI insights"; the website's Macro Mode Highlights and
 * Next Meeting tabs, 0303). GET /api/coach/remote/:id/brief returns the stored brief under remote_call_briefs' RLS:
 * every highlight and next step is tied to a transcript line (callBrief.ts's honesty guards).
 *
 * The phone only READS. Writing a brief is an AI call the website offers on purpose ("brief this call now"); opening a
 * call on the phone never spends it. Which calls have a brief at all (remote calls) is the server's answer — `remote`
 * false means no card, never re-decided here.
 */
export type BriefLine = { text: string };
export type CallBrief = {
  keyPoints: BriefLine[];
  nextSteps: BriefLine[];
  agenda: BriefLine[];
  bringUp: BriefLine[];
};
export type BriefState =
  | { kind: 'none' } // not a remote call, or the brief table isn't there: no card
  | { kind: 'missing' } // a remote call with no brief yet
  | { kind: 'ready'; brief: CallBrief };

export function briefPath(sessionId: string): string {
  return `/api/coach/remote/${encodeURIComponent(sessionId)}/brief`;
}

const lines = (v: unknown): BriefLine[] =>
  (Array.isArray(v) ? v : []).flatMap((x) => {
    const t = (x as { text?: unknown } | null)?.text;
    return typeof t === 'string' && t.trim() ? [{ text: t.trim() }] : [];
  });

/** The route's answer as a card state; null when the reply isn't the promised shape (a failure, never "no brief"). */
export function briefState(reply: unknown): BriefState | null {
  if (!reply || typeof reply !== 'object') return null;
  const r = reply as { available?: unknown; remote?: unknown; brief?: unknown };
  if (r.available === false) return { kind: 'none' };
  if (r.available !== true) return null;
  if (r.remote === false) return { kind: 'none' };
  if (r.brief === null) return { kind: 'missing' };
  if (!r.brief || typeof r.brief !== 'object') return null;
  const b = r.brief as { keyPoints?: unknown; nextSteps?: unknown; nextMeeting?: { agenda?: unknown; bringUp?: unknown } };
  return {
    kind: 'ready',
    brief: {
      keyPoints: lines(b.keyPoints),
      nextSteps: lines(b.nextSteps),
      agenda: lines(b.nextMeeting?.agenda),
      bringUp: lines(b.nextMeeting?.bringUp),
    },
  };
}
