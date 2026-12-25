import { speakerName } from "@/lib/coach/v5/speakerName";

/**
 * A copy of one customer's data (C-SEC-07). When a customer asks what a company holds about them, a company admin finds
 * them exactly as for an erasure (same search, same review: the admin unticks anything that is someone else) and
 * downloads this instead of erasing.
 *
 * WHAT IT HOLDS — the same things an erasure deletes, read before anything is deleted: each confirmed call's words (the
 * current transcript, every line, each speaker named), the notes typed on it, the AI's summary and brief of it; and the
 * confirmed pipeline prospects, contacts and accounts as stored; and every deal or account brief and deal or contact
 * note that names them (the erasure takes all of these too, so they aren't ticked one by one). WHAT IT DOESN'T, said in the file itself so a reader
 * never mistakes it for everything: recordings (downloaded one call at a time from the call), reps' day plans (the
 * rep's own words; how many mention the customer is given), scores, and older transcript versions.
 *
 * Pure: the route reads, this shapes. No legal wording — the file describes what it contains, nothing more.
 */
export type ExportCall = {
  sessionId: string;
  startedAt: string;
  repName: string | null;
  clientLabel: string | null;
  channel: string;
  hasRecording: boolean;
};
export type ExportInput = {
  hint: string;
  generatedAt: string;
  calls: ExportCall[];
  lines: Array<{ session_id: string; speaker: string; text: string; seq: number }>;
  notes: Array<{ session_id: string; body: string; created_at: string; at_ms: number | null }>;
  summaries: Array<{ session_id: string; payload: unknown; created_at: string }>;
  briefs: Array<{ session_id: string; key_points: unknown; next_steps: unknown; transcript_version: number }>;
  prospects: Array<{ name: string | null; organization: string | null }>;
  contacts: Array<{ name: string | null; title: string | null }>;
  accounts: Array<{ name: string | null }>;
  /** Briefs and notes naming the customer (rss_erasure_brief_matches), each with its stored text. */
  briefsAndNotes: Array<{ entity: "deal" | "account" | "deal_note" | "contact_note" | "account_note" | "playbook_note" | "ai_field" | "engage_note" | "deal_todo" | "research_report" | "personal_field"; about: string | null; content: unknown; at: string | null }>;
  dayPlansMentioning: number;
};
// 0516: a deal's playbook note or AI reviewer read, an AI field answer, and an Engage step note naming the customer.
const BRIEF_KIND = { deal: "AI deal brief", account: "AI account brief", deal_note: "Note on a deal", contact_note: "Note on a contact", account_note: "Note on an account", playbook_note: "Playbook note on a deal", ai_field: "AI field answer on a deal", engage_note: "Engage step note", deal_todo: "To-do on a deal", research_report: "AI research report on a deal or account", personal_field: "A teammate's own field on a deal (only they see it in the product)" } as const;

const CHANNEL: Record<string, string> = { phone: "Phone", video: "Video", in_person: "In person" };

export function buildPersonExport(i: ExportInput) {
  const bySession = <T extends { session_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.session_id, [...(m.get(r.session_id) ?? []), r]);
    return m;
  };
  const lines = bySession(i.lines);
  const notes = bySession(i.notes);
  const summaries = bySession(i.summaries);
  const briefs = bySession(i.briefs);
  const latest = <T>(rows: T[] | undefined, key: (r: T) => string | number) =>
    rows?.length ? rows.reduce((a, b) => (key(b) > key(a) ? b : a)) : null;
  const calls = [...i.calls]
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .map((c) => {
      const brief = latest(briefs.get(c.sessionId), (b) => b.transcript_version);
      const summary = latest(summaries.get(c.sessionId), (s) => s.created_at);
      return {
        date: c.startedAt,
        rep: c.repName ?? "A former rep",
        client: c.clientLabel,
        channel: CHANNEL[c.channel] ?? c.channel,
        recording: c.hasRecording ? "Stored; not in this file (download it from the call)" : "None stored",
        transcript: [...(lines.get(c.sessionId) ?? [])]
          .sort((a, b) => a.seq - b.seq)
          .map((l) => ({ speaker: l.speaker === "agent" ? (c.repName ?? speakerName("agent")) : speakerName(l.speaker), text: l.text })),
        notes: [...(notes.get(c.sessionId) ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((n) => ({ written: n.created_at, ...(n.at_ms == null ? {} : { atSecond: Math.floor(n.at_ms / 1000) }), text: n.body })),
        aiSummary: summary?.payload ?? null,
        aiBrief: brief ? { keyPoints: brief.key_points, nextSteps: brief.next_steps } : null,
      };
    });
  return {
    about: i.hint,
    generated: i.generatedAt,
    calls,
    pipelineProspects: i.prospects.map((p) => ({ name: p.name, organization: p.organization })),
    contacts: i.contacts.map((c) => ({ name: c.name, title: c.title })),
    accounts: i.accounts.map((a) => ({ name: a.name })),
    briefsAndNotes: i.briefsAndNotes.map((b) => ({ kind: BRIEF_KIND[b.entity], about: b.about, written: b.at, content: b.content })),
    notIncluded: [
      "Call recordings: each is downloaded from its call.",
      i.dayPlansMentioning
        ? `Reps' day plans: ${i.dayPlansMentioning} mention this customer; a plan is the rep's own writing, so its words are not copied here.`
        : "Reps' day plans: none mention this customer.",
      "Scores and grades of the calls.",
      "Earlier versions of a transcript that was later corrected; only the current words are here.",
      "Anything not ticked when this file was made.",
    ],
  };
}

export const exportFileName = (generatedAt: string) => `customer-data-${generatedAt.slice(0, 10)}.json`;
