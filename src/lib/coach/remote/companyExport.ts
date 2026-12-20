import { toCsv } from "@/lib/export/toCsv";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";

/**
 * A company's calls as one download (C-SEC-26; Gong's terms: "Customer Data, including recorded calls, available to
 * Customer for export or download"). An admin pulls the calls a page at a time; the browser puts them in one ZIP:
 * calls.csv, one transcript file per call, recordings.csv with a link per recording, and a README saying what is and
 * isn't in it. The audio files are linked, not copied into the ZIP: a company's recordings can run to gigabytes, more
 * than a browser can hold in memory, and each link is a plain download.
 *
 * What is left out, and why — the same promises the app keeps one call at a time:
 *   · calls hidden from the admin (a phrase hide or a private mark) are not read at all;
 *   · trimmed lines are not in the transcripts (the current-transcript view already drops them);
 *   · a recording with a trimmed section gets no link, because the file still holds what was trimmed away.
 */

/** Calls per page. Ten long transcripts stay well under the 4.5 MB a serverless response may carry. */
export const EXPORT_PAGE = 10;
/** How long each recording link works. Long enough to download a big export; short enough that a forwarded file goes stale. */
export const LINK_HOURS = 24;

export type ExportLine = { speaker: string; text: string; spokenAt: string | null };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const who = (s: string) => (s === "agent" ? "Rep" : s === "customer" ? "Customer" : "Unclear");

/**
 * One call's transcript as a text file — the single format for a call downloaded on its own
 * (/api/coach/remote/[id]/download?kind=transcript) and for a call inside the company export. Pure.
 */
export function transcriptFileText(args: { clientLabel: string | null; startedAt: string; audioStartedAt: string | null; lines: ExportLine[] }): string {
  const base = Date.parse(audioBaseIso(args.startedAt, args.audioStartedAt) ?? args.startedAt);
  const body = args.lines
    .map((l) => {
      const at = l.spokenAt && Number.isFinite(base) ? `[${mmss(Date.parse(l.spokenAt) - base)}] ` : "";
      return `${at}${who(l.speaker)}: ${l.text}`;
    })
    .join("\n");
  return `${args.clientLabel ?? "Call"} — ${args.startedAt.slice(0, 10)}\n\n${body}\n`;
}

/** A file name for one call: date, client, and the first 8 characters of its id so two calls never share a name. Pure. */
export function callFileBase(c: { id: string; startedAt: string; clientLabel: string | null }): string {
  const name = (c.clientLabel ?? "call").replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "call";
  return `${c.startedAt.slice(0, 10)}-${name}-${c.id.slice(0, 8)}`;
}

/** The page cursor: the last call's start time and id (newest first, id breaks ties). Null = first page; "bad" = refuse. */
const CURSOR = /^(\d{4}-\d{2}-\d{2}T[0-9:.+\-Z]{6,30})\|([0-9a-f-]{36})$/i;
export function parseExportCursor(raw: string | null): { startedAt: string; id: string } | null | "bad" {
  if (raw === null || raw === "") return null;
  const m = CURSOR.exec(raw);
  const at = m?.[1];
  const id = m?.[2];
  if (!at || !id || !Number.isFinite(Date.parse(at))) return "bad";
  return { startedAt: at, id: id.toLowerCase() };
}
export const exportCursorOf = (c: { startedAt: string; id: string }) => `${c.startedAt}|${c.id}`;

export type RecordingState = { url: string } | { none: "no recording" | "trimmed" | "link failed" };

export type ExportedCall = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  channel: string;
  rep: string | null;
  clientLabel: string | null;
  outcome: string | null;
  /** The pipeline deal this call is linked to, by id (a deal's name is event-sourced and lives in the app). */
  dealId: string | null;
  /** The transcript file's text; null when the call has no transcript yet. */
  transcript: string | null;
  recording: RecordingState;
  /** The call's latest Pitch Score (0252): total, band, and whether it counts toward averages. Absent = not scored. */
  score?: { total: number; band: string | null; counted: boolean } | null;
};

const RECORDING_WORDS: Record<string, string> = {
  "no recording": "No recording kept",
  trimmed: "Has a trimmed section, so the file isn't shared",
  "link failed": "Couldn't make a link; export again for this call",
};

/** calls.csv: one row per call. Cells are formula-guarded by toCsv. Pure. */
export function callsCsv(calls: ExportedCall[]): string {
  return toCsv(
    calls.map((c) => ({
      call_id: c.id,
      started_at: c.startedAt,
      ended_at: c.endedAt ?? "",
      channel: c.channel,
      rep: c.rep ?? "",
      client: c.clientLabel ?? "",
      outcome: c.outcome ?? "",
      deal_id: c.dealId ?? "",
      pitch_score: c.score ? String(c.score.total) : "",
      score_band: c.score?.band ?? "",
      score_counted: c.score ? (c.score.counted ? "yes" : "no") : "",
      transcript_file: c.transcript === null ? "" : `transcripts/${callFileBase(c)}.txt`,
      recording: "url" in c.recording ? "Linked in recordings.csv" : RECORDING_WORDS[c.recording.none],
    })),
    ["call_id", "started_at", "ended_at", "channel", "rep", "client", "outcome", "deal_id", "pitch_score", "score_band", "score_counted", "transcript_file", "recording"],
  );
}

/** recordings.csv: the calls that have a link, with when the links stop working. Pure. */
export function recordingsCsv(calls: ExportedCall[], expiresAt: string): string {
  return toCsv(
    calls.flatMap((c) => ("url" in c.recording ? [{ call_id: c.id, file: callFileBase(c), link: c.recording.url, link_expires: expiresAt }] : [])),
    ["call_id", "file", "link", "link_expires"],
  );
}

/** README.txt: what the ZIP holds and what it leaves out, in counts. Pure. */
export function exportReadme(args: { company: string | null; at: string; calls: ExportedCall[]; expiresAt: string; records?: string[] }): string {
  const n = args.calls.length;
  const withText = args.calls.filter((c) => c.transcript !== null).length;
  const linked = args.calls.filter((c) => "url" in c.recording).length;
  const trimmed = args.calls.filter((c) => "none" in c.recording && c.recording.none === "trimmed").length;
  const failed = args.calls.filter((c) => "none" in c.recording && c.recording.none === "link failed").length;
  return [
    `Calls exported from EloState${args.company ? ` for ${args.company}` : ""} on ${args.at.slice(0, 10)}.`,
    "Phone and video calls.",
    "",
    `calls.csv        ${n} call${n === 1 ? "" : "s"}, newest first: when, channel, rep, client, outcome, linked deal id and the latest Pitch Score.`,
    `transcripts/     ${withText} transcript${withText === 1 ? "" : "s"}, one text file per call.`,
    `recordings.csv   ${linked} recording link${linked === 1 ? "" : "s"}. Each link downloads the audio file until ${args.expiresAt}. After that, export again.`,
    ...(args.records ?? []),
    "",
    "Left out:",
    "- Calls hidden from you, by a hidden phrase or a private mark, are not in this export.",
    "- Trimmed sections are not in the transcripts.",
    trimmed ? `- ${trimmed} recording${trimmed === 1 ? " has" : "s have"} a trimmed section, so no link is given: the file still holds what was trimmed.` : null,
    failed ? `- ${failed} recording link${failed === 1 ? "" : "s"} couldn't be made. Export again to try those calls.` : null,
    "",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");
}
