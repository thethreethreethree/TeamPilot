/**
 * Engage flows (Gong M24 sequences, M25 call outcomes), as rules. A flow is ordered steps (email, call, task, and a
 * manual LinkedIn message, 0492), each with
 * a delay after the step before it (the first after enrolment), in hours or business days. An enrolment is one person
 * (a contact on a deal) going through one flow. Pure, so the schedule and the state rules are tested.
 */
export type StepKind = "email" | "call" | "task" | "linkedin";
/** Every step kind (0492 added "linkedin": the rep sends the flow's message on LinkedIn themselves). */
export const STEP_KINDS: readonly StepKind[] = ["email", "call", "task", "linkedin"];
/** Gong F24.3 preset recipients: an email step can copy the sending rep's manager (CC or BCC). Email steps only. */
export const STEP_COPIES = ["cc_manager", "bcc_manager"] as const;
export type StepCopy = (typeof STEP_COPIES)[number];
export type Step = { kind: StepKind; delay: { amount: number; unit: "hours" | "business_days" }; title: string; body?: string; copy?: StepCopy };

export class FlowError extends Error {}

/** A flow's steps, checked: 1–15 steps, delays 0–30 business days or 0–720 hours, a title on each. */
export function checkSteps(steps: Step[]): Step[] {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 15) throw new FlowError("A flow has 1 to 15 steps.");
  for (const [i, s] of steps.entries()) {
    if (!STEP_KINDS.includes(s.kind)) throw new FlowError(`Step ${i + 1}: unknown kind.`);
    const max = s.delay.unit === "hours" ? 720 : 30;
    if (!Number.isInteger(s.delay.amount) || s.delay.amount < 0 || s.delay.amount > max) throw new FlowError(`Step ${i + 1}: the delay must be 0–${max} ${s.delay.unit === "hours" ? "hours" : "business days"}.`);
    if (!s.title?.trim() || s.title.length > 120) throw new FlowError(`Step ${i + 1} needs a title of 1–120 characters.`);
    if (s.copy !== undefined && (s.kind !== "email" || !STEP_COPIES.includes(s.copy))) throw new FlowError(`Step ${i + 1}: only an email step can copy the manager.`);
  }
  return steps;
}

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** The weekday (0 = Sunday) of an instant in `timeZone`; an unknown zone reads as UTC. */
function weekdayIn(ms: number, timeZone: string): number {
  try {
    const w = WEEKDAY[new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(ms)];
    if (w !== undefined) return w;
  } catch {
    /* unknown zone: UTC below */
  }
  return new Date(ms).getUTCDay();
}

/**
 * Add business days (Mon–Fri) to an instant; 0 keeps the day but moves a weekend to Monday. Weekends are the company's
 * (`timeZone`, companies.timezone; review 2026-12-14): judged in UTC, a Friday-evening enrolment on the US west coast
 * was already Saturday, and its step fell due on the rep's Sunday. Days are whole 24-hour steps.
 */
export function addBusinessDays(fromIso: string, days: number, timeZone = "UTC"): string {
  const DAY = 86_400_000;
  let t = Date.parse(fromIso);
  const isWeekend = () => {
    const w = weekdayIn(t, timeZone);
    return w === 0 || w === 6;
  };
  while (isWeekend()) t += DAY;
  let left = days;
  while (left > 0) {
    t += DAY;
    if (!isWeekend()) left -= 1;
  }
  return new Date(t).toISOString();
}

/** When a step falls due, from the moment the one before it was done (or the enrolment started). */
export function dueAfter(prevDoneIso: string, step: Step, timeZone = "UTC"): string {
  if (step.delay.unit === "hours") return new Date(Date.parse(prevDoneIso) + step.delay.amount * 3_600_000).toISOString();
  return addBusinessDays(prevDoneIso, step.delay.amount, timeZone);
}

// ── Enrolment states ────────────────────────────────────────────────────────────────────────────────────────────────
export type EnrolState = "active" | "paused" | "finished" | "removed";
export type EnrolAction = "complete_step" | "skip_step" | "pause" | "resume" | "remove" | "replied" | "meeting_booked" | "opted_out" | "snooze";

/**
 * The rules (Gong's ruleset defaults, M24 F24.4, as one fixed set — plan E2): a reply or a booked meeting finishes the
 * enrolment; an opt-out removes it and the person can't be enrolled again; finishing the last step finishes it.
 * Returns the new state and the step index; throws on an action that doesn't apply.
 */
export function applyAction(state: EnrolState, stepIndex: number, stepCount: number, action: EnrolAction): { state: EnrolState; stepIndex: number } {
  const done = state === "finished" || state === "removed";
  if (done) throw new FlowError("This enrolment has ended.");
  switch (action) {
    case "complete_step":
    case "skip_step":
      if (state !== "active") throw new FlowError("Resume the enrolment first.");
      return stepIndex + 1 >= stepCount ? { state: "finished", stepIndex: stepCount } : { state: "active", stepIndex: stepIndex + 1 };
    case "pause":
      if (state !== "active") throw new FlowError("Only an active enrolment can be paused.");
      return { state: "paused", stepIndex };
    case "resume":
      if (state !== "paused") throw new FlowError("Only a paused enrolment can be resumed.");
      return { state: "active", stepIndex };
    case "snooze":
      // 0425 (F26.3): put off the current step; the state and step stay — the replay moves its due time.
      if (state !== "active") throw new FlowError("Only an active step can be snoozed.");
      return { state, stepIndex };
    case "replied":
    case "meeting_booked":
      return { state: "finished", stepIndex };
    case "opted_out":
    case "remove":
      return { state: "removed", stepIndex };
  }
}

// ── Call outcomes (M25 F25.7, F25.8) ────────────────────────────────────────────────────────────────────────────────
export type Outcome = { key: string; label: string; connected: boolean; sentiment: "positive" | "neutral" | "negative" };
/** Gong's default list (F25.7), our wording. One company-wide set (plan E3). */
export const DEFAULT_OUTCOMES: Outcome[] = [
  { key: "no_voicemail", label: "No answer, no voicemail", connected: false, sentiment: "neutral" },
  { key: "left_voicemail", label: "Left a voicemail", connected: false, sentiment: "neutral" },
  { key: "not_in_service", label: "Number not in service", connected: false, sentiment: "negative" },
  { key: "busy", label: "Busy", connected: false, sentiment: "neutral" },
  { key: "follow_up", label: "Follow up", connected: true, sentiment: "positive" },
  { key: "meeting_booked", label: "Meeting booked", connected: true, sentiment: "positive" },
  { key: "bad_timing", label: "Bad timing", connected: true, sentiment: "neutral" },
  { key: "has_solution", label: "Already has a solution", connected: true, sentiment: "negative" },
  { key: "wrong_person", label: "Wrong person", connected: true, sentiment: "neutral" },
  { key: "wrong_number", label: "Wrong number", connected: false, sentiment: "negative" },
  { key: "referral", label: "Gave a referral", connected: true, sentiment: "positive" },
  { key: "not_a_fit", label: "Not a fit", connected: true, sentiment: "negative" },
  { key: "opt_out", label: "Asked not to be contacted", connected: true, sentiment: "negative" },
  { key: "hung_up", label: "Hung up", connected: true, sentiment: "negative" },
  { key: "gatekeeper", label: "Reached a gatekeeper", connected: true, sentiment: "neutral" },
  { key: "not_interested", label: "Not interested", connected: true, sentiment: "negative" },
];

/** Connect rate = connected outcomes ÷ calls with an outcome; null with none. */
export function connectRate(outcomeKeys: string[], outcomes: Outcome[] = DEFAULT_OUTCOMES): number | null {
  const known = outcomeKeys.map((k) => outcomes.find((o) => o.key === k)).filter((o): o is Outcome => !!o);
  if (!known.length) return null;
  return known.filter((o) => o.connected).length / known.length;
}

/** What an outcome does to the enrolment: a booked meeting finishes it; an opt-out removes it. Others just complete the step. */
export function outcomeAction(key: string): EnrolAction {
  if (key === "meeting_booked") return "meeting_booked";
  if (key === "opt_out") return "opted_out";
  return "complete_step";
}

/** Fill a step's text: {first_name}, {name}, {company}, {deal}, and (F24.3, 2026-12-06) the sender's side — {my_name}
 *  and {my_manager}, the enrolment's rep and that rep's manager. A placeholder with nothing to fill is left visible as
 *  "[company]", so the rep sees the gap before sending, never an email that says "Hi ,". {my_booking_link} (0489,
 *  C-ENG-52) is the rep's own scheduling page. */
export function fillTemplate(
  text: string,
  v: { name?: string | null; company?: string | null; deal?: string | null; myName?: string | null; myManager?: string | null; myBookingLink?: string | null },
): string {
  const first = v.name?.trim().split(/\s+/)[0] ?? "";
  const map: Record<string, string> = {
    first_name: first,
    name: v.name?.trim() ?? "",
    company: v.company?.trim() ?? "",
    deal: v.deal?.trim() ?? "",
    my_name: v.myName?.trim() ?? "",
    my_manager: v.myManager?.trim() ?? "",
    my_booking_link: v.myBookingLink?.trim() ?? "",
  };
  return text.replace(/\{(first_name|name|company|deal|my_name|my_manager|my_booking_link)\}/g, (_, k: string) => map[k] || `[${k}]`);
}

export type Activity = { stepIndex: number; action: EnrolAction; createdAt: string; /** 0425: set on a snooze only. */ snoozeUntil?: string | null };
/**
 * Replay an enrolment's activities (oldest first) into its state, current step and when that step falls due. An
 * activity that doesn't apply where it lands is ignored (like the playbook's replay), so a double click can't skip two.
 */
export function replayEnrolment(steps: Step[], startedAt: string, acts: Activity[], timeZone = "UTC"): { state: EnrolState; stepIndex: number; dueAt: string | null; snoozedUntil: string | null } {
  let state: EnrolState = "active";
  let stepIndex = 0;
  let base = startedAt;
  // 0425 (F26.3): the latest snooze on the CURRENT step; moving to another step ends it.
  let snooze: string | null = null;
  for (const a of acts) {
    if (a.stepIndex !== stepIndex && (a.action === "complete_step" || a.action === "skip_step" || a.action === "snooze")) continue; // a stale step
    try {
      // A step done or skipped while paused (review 2026-12-20) can only be a click racing the pause: the route refuses it
      // otherwise. The work happened, so it counts — the step moves on and the flow stays paused. Ignoring it left the
      // step undoable for good (0556 refuses a second finish of one step) and the Today view (0555) disagreeing.
      const pausedFinish: boolean = state === "paused" && (a.action === "complete_step" || a.action === "skip_step");
      const next: { state: EnrolState; stepIndex: number } = pausedFinish
        ? stepIndex + 1 >= steps.length ? { state: "finished", stepIndex: steps.length } : { state: "paused", stepIndex: stepIndex + 1 }
        : applyAction(state, stepIndex, steps.length, a.action);
      if (next.stepIndex !== stepIndex) {
        base = a.createdAt;
        snooze = null;
      }
      if (a.action === "snooze" && a.snoozeUntil && !Number.isNaN(Date.parse(a.snoozeUntil))) snooze = new Date(a.snoozeUntil).toISOString();
      state = next.state;
      stepIndex = next.stepIndex;
    } catch {
      /* not allowed from here: ignored, the replay is the rule */
    }
  }
  const step = steps[stepIndex];
  if (state !== "active" || !step) return { state, stepIndex, dueAt: null, snoozedUntil: null };
  const due = dueAfter(base, step, timeZone);
  // A snooze can only put a step off — never bring it forward (snoozing a step not yet due changes nothing).
  const snoozed = snooze !== null && Date.parse(snooze) > Date.parse(due);
  return { state, stepIndex, dueAt: snoozed ? snooze : due, snoozedUntil: snoozed ? snooze : null };
}

/** The snooze lengths a rep is offered (0425 allows up to 31 days). */
export const SNOOZE_DAYS = [1, 3, 7] as const;

// ── Analytics (plan E2; Gong F26.7–F26.9) ─────────────────────────────────────────────────────────────────────────
export type StatActivity = { enrolmentId: string; flowId: string; repId: string; stepKind: StepKind | null; action: EnrolAction; outcome: string | null };
export type StatRow = { key: string; people: number; stepsDone: number; emails: number; calls: number; connectRate: number | null; meetings: number; replies: number; optOuts: number };

/** Per flow or per rep: activity counts and connect rate (connected outcomes ÷ calls with an outcome). Pure. */
export function engageStats(acts: StatActivity[], enrolments: Array<{ id: string; flowId: string; repId: string }>, by: "flow" | "rep"): StatRow[] {
  const keyOf = (x: { flowId: string; repId: string }) => (by === "flow" ? x.flowId : x.repId);
  const rows = new Map<string, StatRow & { outcomes: string[] }>();
  const row = (k: string) => rows.get(k) ?? rows.set(k, { key: k, people: 0, stepsDone: 0, emails: 0, calls: 0, connectRate: null, meetings: 0, replies: 0, optOuts: 0, outcomes: [] }).get(k)!;
  for (const e of enrolments) row(keyOf(e)).people += 1;
  for (const a of acts) {
    const r = row(keyOf(a));
    if (a.action === "complete_step" || a.action === "meeting_booked" || (a.action === "opted_out" && a.outcome)) {
      r.stepsDone += 1;
      if (a.stepKind === "email") r.emails += 1;
      if (a.stepKind === "call") r.calls += 1;
    }
    if (a.outcome) r.outcomes.push(a.outcome);
    if (a.action === "meeting_booked") r.meetings += 1;
    if (a.action === "replied") r.replies += 1;
    if (a.action === "opted_out") r.optOuts += 1;
  }
  return [...rows.values()].map(({ outcomes, ...r }) => ({ ...r, connectRate: connectRate(outcomes) })).sort((a, b) => b.people - a.people || a.key.localeCompare(b.key));
}

// ── Step analytics (RSS Phase 20c; Gong F26.9: step-level metrics count activities, not people; drill to ≤200) ────────
export const STEP_MEASURES = ["done", "skipped", "connected", "meetings", "replied", "opted_out"] as const;
export type StepMeasure = (typeof STEP_MEASURES)[number];
export const STEP_PEOPLE_CAP = 200;
export type StepStat = {
  index: number;
  kind: StepKind;
  title: string;
  done: number;
  skipped: number;
  /** Call steps logged with an outcome; connectRate is connected ÷ that. */
  calls: number;
  connected: number;
  connectRate: number | null;
  meetings: number;
  replied: number;
  optedOut: number;
  /** Per measure, the enrolments behind the count (each once, up to STEP_PEOPLE_CAP), and whether the list was cut. */
  people: Record<StepMeasure, { ids: string[]; more: boolean }>;
};

/**
 * Per step of one flow: what was done there, counting ACTIVITIES (two calls to one person on a step count twice, as
 * Gong counts), and who is behind each count. "Done" counts the same moves engageStats counts as a step done, so the
 * flow row and its steps agree. A snooze is not a step done. Pure.
 */
export function stepStats(steps: Step[], acts: Array<{ enrolmentId: string; stepIndex: number; action: EnrolAction; outcome: string | null }>): StepStat[] {
  const rows: StepStat[] = steps.map((s, index) => ({
    index, kind: s.kind, title: s.title, done: 0, skipped: 0, calls: 0, connected: 0, connectRate: null, meetings: 0, replied: 0, optedOut: 0,
    people: Object.fromEntries(STEP_MEASURES.map((m) => [m, { ids: [], more: false }])) as unknown as StepStat["people"],
  }));
  const outcomes = rows.map(() => [] as string[]);
  const seen = rows.map(() => new Map<StepMeasure, Set<string>>());
  const add = (i: number, m: StepMeasure, id: string) => {
    const set = seen[i]!.get(m) ?? seen[i]!.set(m, new Set()).get(m)!;
    if (set.has(id)) return;
    set.add(id);
    const p = rows[i]!.people[m];
    if (p.ids.length < STEP_PEOPLE_CAP) p.ids.push(id);
    else p.more = true;
  };
  for (const a of acts) {
    const r = rows[a.stepIndex];
    if (!r) continue;
    const i = a.stepIndex;
    if (a.action === "complete_step" || a.action === "meeting_booked" || (a.action === "opted_out" && a.outcome)) {
      r.done += 1;
      add(i, "done", a.enrolmentId);
    }
    if (a.action === "skip_step") {
      r.skipped += 1;
      add(i, "skipped", a.enrolmentId);
    }
    if (a.outcome && r.kind === "call") {
      outcomes[i]!.push(a.outcome);
      r.calls += 1;
      if (DEFAULT_OUTCOMES.find((o) => o.key === a.outcome)?.connected) {
        r.connected += 1;
        add(i, "connected", a.enrolmentId);
      }
    }
    if (a.action === "meeting_booked") {
      r.meetings += 1;
      add(i, "meetings", a.enrolmentId);
    }
    if (a.action === "replied") {
      r.replied += 1;
      add(i, "replied", a.enrolmentId);
    }
    if (a.action === "opted_out") {
      r.optedOut += 1;
      add(i, "opted_out", a.enrolmentId);
    }
  }
  return rows.map((r, i) => ({ ...r, connectRate: connectRate(outcomes[i]!) }));
}

/**
 * 0553 (C-ENG-05): per-template results. THE RULES, stated so they can be checked:
 *   · Sent: a done email step that carries the template (one per activity).
 *   · People: the enrolments it was sent to, each once.
 *   · Replied: an enrolment whose reply came after an email from this template, with no other email step done in
 *     between — the reply is credited to the last email sent, and an email written without a template credits none.
 *     Each enrolment counts once per template; a reply with no earlier email in the window is credited to nothing.
 * Pure: acts may come in any order; they are read in id order.
 */
export type TemplateStat = { templateId: string; sent: number; people: number; replied: number };
export function templateStats(acts: Array<{ id: number; enrolmentId: string; action: EnrolAction; emailStep: boolean; templateId: string | null }>): TemplateStat[] {
  const last = new Map<string, string | null>();
  const sent = new Map<string, number>();
  const people = new Map<string, Set<string>>();
  const replied = new Map<string, Set<string>>();
  const setOf = (m: Map<string, Set<string>>, k: string) => m.get(k) ?? m.set(k, new Set()).get(k)!;
  for (const a of [...acts].sort((x, y) => x.id - y.id)) {
    if (a.action === "complete_step" && a.emailStep) {
      last.set(a.enrolmentId, a.templateId);
      if (a.templateId) {
        sent.set(a.templateId, (sent.get(a.templateId) ?? 0) + 1);
        setOf(people, a.templateId).add(a.enrolmentId);
      }
    } else if (a.action === "replied") {
      const t = last.get(a.enrolmentId);
      if (t) setOf(replied, t).add(a.enrolmentId);
    }
  }
  return [...sent.keys()]
    .map((t) => ({ templateId: t, sent: sent.get(t)!, people: people.get(t)!.size, replied: replied.get(t)?.size ?? 0 }))
    .sort((a, b) => b.sent - a.sent || a.templateId.localeCompare(b.templateId));
}
