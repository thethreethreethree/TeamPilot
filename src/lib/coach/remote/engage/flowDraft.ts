/**
 * A flow drafted from a description (gap C-AI-30: "no creation of … flows from chat"). A person says in plain words
 * what the outreach should be; the AI proposes the flow's name and steps; the proposal opens in the flow editor and
 * nothing is saved until they press Save there (§3.3: the AI drafts, the person decides) — through the flows route's own
 * checks (checkSteps). A step that can't be made valid is dropped and counted; at least one must survive. The model is
 * told not to invent facts about the product, prices or the customer (an email body is a template the rep edits). Pure.
 */
import { checkSteps, FlowError, STEP_KINDS, type Step, type StepKind } from "./flows";

export const FLOW_DESCRIPTION_MIN = 10;
export const FLOW_DESCRIPTION_MAX = 1000;
const MAX_STEPS = 15;

export const FLOW_DRAFT_SYSTEM = `You turn a salesperson's plain description of an outreach sequence into ONE flow for their sales tool. Answer as JSON only.

Return exactly: {"name": "<short flow name, at most 80 characters>", "steps": [{...}, ...]}

steps — 1 to ${MAX_STEPS}, in order, each:
  {"kind": "email"|"call"|"task"|"linkedin",
   "wait": <whole number>, "unit": "business_days"|"hours",   how long after the previous step (the first: after enrolment)
   "title": "<what the step is, at most 120 characters>",
   "body": "<optional: for an email or linkedin step, a short message the rep will edit; for a call, talking points>"}

- business_days: 0 to 30. hours: 0 to 720.
- Use only the steps the description asks for; if it gives a count of touches or days, follow it.
- You may use these fill-ins, written exactly so: {first_name} (the contact), {company}, {deal}, {my_name} (the rep).
- Never invent prices, discounts, product claims, customer facts or names. Where the rep must fill something in, write
  it in square brackets, like [the date you spoke] or [the result they wanted].
- No preamble, no markdown.`;

export function flowDraftPrompt(description: string): string {
  return `What the person wants:\n"""\n${description}\n"""`;
}

/** The model's answer, checked: null when nothing usable came back; invalid steps are dropped and counted. */
export function parseFlowDraft(text: string): { name: string; steps: Step[]; dropped: number } | null {
  let raw: unknown;
  try {
    const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    raw = JSON.parse(t);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { name?: unknown; steps?: unknown };
  const name = typeof o.name === "string" ? o.name.trim().slice(0, 80) : "";
  if (!name || !Array.isArray(o.steps)) return null;
  const steps: Step[] = [];
  let dropped = 0;
  for (const s of o.steps.slice(0, MAX_STEPS)) {
    const step = toStep(s);
    if (!step) {
      dropped++;
      continue;
    }
    try {
      checkSteps([step]);
      steps.push(step);
    } catch (e) {
      if (!(e instanceof FlowError)) throw e;
      dropped++;
    }
  }
  dropped += Math.max(0, o.steps.length - MAX_STEPS);
  return steps.length ? { name, steps, dropped } : null;
}

function toStep(v: unknown): Step | null {
  if (!v || typeof v !== "object") return null;
  const s = v as { kind?: unknown; wait?: unknown; unit?: unknown; title?: unknown; body?: unknown };
  if (typeof s.kind !== "string" || !STEP_KINDS.includes(s.kind as StepKind)) return null;
  const unit = s.unit === "hours" ? "hours" : s.unit === "business_days" ? "business_days" : null;
  if (!unit || typeof s.wait !== "number" || !Number.isInteger(s.wait)) return null;
  const title = typeof s.title === "string" ? s.title.trim() : "";
  if (!title || title.length > 120) return null;
  const body = typeof s.body === "string" && s.body.trim() ? s.body.trim().slice(0, 4000) : undefined;
  return { kind: s.kind as StepKind, delay: { amount: s.wait, unit }, title, ...(body ? { body } : {}) };
}
