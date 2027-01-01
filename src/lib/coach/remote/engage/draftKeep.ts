/**
 * An Engage step card's draft, kept in this tab across the card remounting (cross-exam round 60). Snoozing or pausing a
 * step moves its card from the due list to "Coming up and paused", and switching the order or Mine/Team regroups the
 * list: each is a different parent, so React mounts a new card and the paid AI draft (and any rewrite) on the old one was
 * thrown away. The card now reads its draft back from here, keyed by enrolment and step, and writes it on every change.
 *
 * sessionStorage: this tab only, kept across a reload (so a kept draft need not hold the automatic update), gone when the
 * tab closes. An entry older than a day is dropped when any entry is read. Mark sent clears its card's entry. Storage that
 * is unavailable (private mode, full) reports false, and the card then marks its paid draft as saved nowhere.
 */

export type KeptDraft = {
  draft: string | null;
  subject: string | null;
  paidShown: boolean;
  beforeRephrase: string | null;
  paidBeforeRephrase: boolean;
  draftOpened: string[];
  templateUsed: string | null;
  /** The Note box as typed (review round 61): words typed and not yet sent are kept with the card like its draft. */
  note: string;
  /**
   * Which step this was written for (review round 61): the key holds the step's position, and a flow edited while a draft
   * is kept can put another step at that position. An entry for a different step is not read back. Absent: not checked.
   */
  step?: string;
  /**
   * Set on every draft kept since the step count left the signature (cross-exam round 63). Only a draft without it may be
   * read as the old "kind|title|count" format: a current step titled "Follow-up|2" is not the step renamed "Follow-up".
   */
  sig?: 2;
};

/**
 * The step a kept draft belongs to: its kind and title (review round 61). Not the flow's step count (supervisor round 62):
 * a step added at the end of the flow does not change this step, and must not make its paid draft unreadable.
 */
export function stepSignature(step: { kind: string; title?: string | null } | null): string {
  return step ? `${step.kind}|${step.title ?? ""}` : "none";
}

const PREFIX = "elostate-engage-draft:";
/** How long a kept draft lasts after its last change. */
export const DRAFT_KEEP_MS = 24 * 60 * 60 * 1000;

const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

function parse(raw: string | null, now: number): KeptDraft | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Record<string, unknown> | null;
    if (!p || typeof p !== "object") return null;
    if (typeof p.savedAt !== "number" || !Number.isFinite(p.savedAt) || now - p.savedAt > DRAFT_KEEP_MS) return null;
    const draft = strOrNull(p.draft);
    const subject = strOrNull(p.subject);
    const note = typeof p.note === "string" ? p.note : "";
    if (draft === null && subject === null && !note) return null;
    return {
      draft,
      subject,
      paidShown: p.paidShown === true && draft !== null,
      beforeRephrase: strOrNull(p.beforeRephrase),
      paidBeforeRephrase: p.paidBeforeRephrase === true,
      draftOpened: Array.isArray(p.draftOpened) ? p.draftOpened.filter((n): n is string => typeof n === "string") : [],
      templateUsed: strOrNull(p.templateUsed),
      note,
      ...(typeof p.step === "string" ? { step: p.step } : {}),
      ...(p.sig === 2 ? { sig: 2 as const } : {}),
    };
  } catch {
    return null;
  }
}

/** Drops every entry older than a day, or that is not a draft. */
function sweep(now: number): void {
  const stale: string[] = [];
  for (let i = 0; i < sessionStorage.length; i++) {
    const k = sessionStorage.key(i);
    if (k && k.startsWith(PREFIX) && !parse(sessionStorage.getItem(k), now)) stale.push(k);
  }
  for (const k of stale) sessionStorage.removeItem(k);
}

/**
 * True when a kept signature names this step. A draft kept by the previous release (no `sig`) added "|<step count>", which
 * is read as the same step; a draft kept since must match exactly.
 */
function sameStep(kept: string, step: string, current: boolean): boolean {
  if (kept === step) return true;
  return !current && kept.startsWith(`${step}|`) && /^\d+$/.test(kept.slice(step.length + 1));
}

/** The card's kept draft, if one was kept in the last day for this step (a draft kept for another step is not). */
export function readKeptDraft(key: string, now: number = Date.now(), step?: string): KeptDraft | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    sweep(now);
    const kept = parse(sessionStorage.getItem(PREFIX + key), now);
    if (kept && step !== undefined && kept.step !== undefined && !sameStep(kept.step, step, kept.sig === 2)) return null;
    return kept;
  } catch {
    return null;
  }
}

/**
 * Keeps the card's draft (or, when the card shows the flow's own text again, forgets it). True when the card's state is
 * safe across a remount and a reload; false when storage refused it.
 */
export function keepDraft(key: string, d: KeptDraft, now: number = Date.now()): boolean {
  try {
    if (typeof sessionStorage === "undefined") return false;
    if (d.draft === null && d.subject === null && !d.note) {
      sessionStorage.removeItem(PREFIX + key);
      return true;
    }
    sessionStorage.setItem(PREFIX + key, JSON.stringify({ ...d, ...(d.step !== undefined ? { sig: 2 } : {}), savedAt: now }));
    return true;
  } catch {
    return false;
  }
}

/** Forgets the card's draft (Mark sent, or the step otherwise finished). */
export function forgetDraft(key: string): void {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(PREFIX + key);
  } catch {
    /* unavailable: nothing was kept */
  }
}

/**
 * What stays in a note box after the note `sent` was saved with a step (a pause): nothing when the box still holds just
 * that note, only the words added when the box begins with it, and otherwise the box as it is (it was changed, so its
 * words were not the ones sent).
 */
export function noteLeftAfterSend(box: string, sent: string): string {
  const now = box.trim();
  const was = sent.trim();
  if (now === was) return "";
  if (!was) return box;
  // Only at a word's end: "Out of office" then "s are shut" was a different word, not words added. Punctuation ends the
  // word only when a space or the end follows it (cross-exam round 64): "5" then ".50", "1" then ",000" or "follow"
  // then "-up" carried the same word on.
  if (now.startsWith(was) && /^(?:\s|[.,;:!?-]+(?:\s|$))/.test(now.slice(was.length))) return now.slice(was.length).replace(/^[\s.,;:!?-]+/, "");
  return box;
}
