/**
 * The Diagnose page's close-the-loop requests, in order: save the hypothesis as a draft problem with its signals,
 * surface it (where the database runs the Understanding Gate, 0190), then close it with the chosen action
 * (close_problem, which writes the resolution and the problem.resolved event).
 *
 * Why the surface step is its own request (audit 2026-12-15): the page used to ask the create route for
 * `targetStatus: "surfaced"`. The route has no such field and saves every problem as a draft, so the gate only ran
 * inside the close; a hold read as "Close-the-loop failed", and each retry added another draft that, problems being
 * append-only, could never be removed. Now a hold is said in the gate's words, and a retry reuses the draft it made.
 */

export type Hypothesis = { title: string; kind: string; diagnosis: string; signalIds: string[] };
export type Chosen = { action: string; reasoning: string; expectedOutcome?: string | null };
export type DraftMemo = { key: string; id: string } | null;
export type CloseLoopResult =
  | { ok: true; resolutionId: string | null }
  | { ok: false; error: string; draft: DraftMemo };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const json = (body: unknown): RequestInit["body"] => JSON.stringify(body);
const headers = { "Content-Type": "application/json" };
// A failed request's body may be HTML or empty; its wording falls back to ours.
const readJson = async (r: Response): Promise<Record<string, unknown>> => {
  try {
    const v = await r.json();
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const text = (v: unknown, fallback: string) => (typeof v === "string" && v ? v : fallback);

export function hypothesisKey(h: Hypothesis): string {
  return JSON.stringify([h.title, h.kind, h.diagnosis, h.signalIds]);
}

export async function closeLoopRequests(fetchFn: Fetch, h: Hypothesis, chosen: Chosen, draft: DraftMemo): Promise<CloseLoopResult> {
  const key = hypothesisKey(h);
  let memo: DraftMemo = draft?.key === key ? draft : null;

  if (!memo) {
    const res = await fetchFn("/api/problems", {
      method: "POST",
      headers,
      body: json({ title: h.title, kind: h.kind, diagnosis: h.diagnosis, signalIds: h.signalIds }),
    });
    const data = await readJson(res);
    // A draft saved before its signals failed to link still returns its id: keep it so the retry reuses it.
    const id = typeof data.problemId === "string" ? data.problemId : null;
    if (id) memo = { key, id };
    if (!res.ok) return { ok: false, error: text(data.error, "Could not save the problem."), draft: memo };
    if (!memo) return { ok: false, error: "The problem was saved but no id came back. Open it from Problems.", draft: null };
  }

  const surface = await fetchFn("/api/problems", { method: "PATCH", headers, body: json({ id: memo.id, status: "surfaced" }) });
  if (!surface.ok) {
    const data = await readJson(surface);
    const error = data.gateHold
      ? `Understanding Gate held: ${text(data.error, "not enough evidence yet.")} The hypothesis is kept as a draft in Problems; trying again uses the same draft.`
      : text(data.error, "Could not surface the problem.");
    return { ok: false, error, draft: memo };
  }

  const close = await fetchFn("/api/diagnosis/close", {
    method: "POST",
    headers,
    body: json({ problemId: memo.id, action: chosen.action, reasoning: chosen.reasoning, expectedOutcome: chosen.expectedOutcome }),
  });
  const data = await readJson(close);
  if (!close.ok) return { ok: false, error: text(data.error, "Close-the-loop failed."), draft: memo };
  return { ok: true, resolutionId: typeof data.resolutionId === "string" ? data.resolutionId : null };
}
