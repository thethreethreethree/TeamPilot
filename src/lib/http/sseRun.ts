/**
 * A streamed paid run, read to its end for usePaidRunHold (sweep 2026-12-26): the daily briefing and the chat summary.
 *
 * usePaidRunHold judges one JSON answer, but these routes answer 200 at once and write the run as server-sent events
 * (delta, gate, done, error). This reads the stream, hands each delta to the screen as it comes, and turns the end into
 * the answer the hook judges:
 *
 *   done          → a 200 with the done event's fields (and `suppressed` with the reason when a gate event came first).
 *   error         → a 502 with the route's own sentence: the run has ended, so it is a refusal, said in its words.
 *   cut off       → thrown as SseRunCutOff (a read that failed, or the end with no done or error). A streamed 200 starts
 *                   before the run, so unlike a JSON 2xx cut off, it does not mean the run has finished; and the platform
 *                   cutting a stream off at maxDuration stops the function before its finally gives the run claim back.
 *                   usePaidRunHold holds such a run until that claim goes stale, like a 504 (review round 48).
 *
 * Anything that is not a stream (a 409 busy answer, a refusal, a gateway's page) is passed on as it came.
 */
export type SseRunHandlers = { delta?: (text: string) => void };

/** A run's error event that came with no sentence of its own. */
export const SSE_RUN_FAILED = "The run failed before it finished. Try again.";

/** A stream that started and was cut off before its done or error event (review round 48). */
export class SseRunCutOff extends Error {
  constructor() {
    super("The answer was cut off before the run finished.");
    this.name = "SseRunCutOff";
  }
}

function answer(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export async function sseRunAnswer(res: Response, on: SseRunHandlers = {}): Promise<Response> {
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !res.body || !type.includes("text/event-stream")) return res;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let gate: string | null = null;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      throw new SseRunCutOff();
    }
    const { done, value } = chunk;
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let at: number;
    while ((at = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      let event = "message";
      let data = "";
      for (const line of raw.split("\n")) {
        const t = line.trim();
        if (t.startsWith("event:")) event = t.slice(6).trim();
        else if (t.startsWith("data:")) data += t.slice(5).trim();
      }
      if (!data) continue;
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(data) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (event === "delta") {
        if (typeof payload.text === "string") on.delta?.(payload.text);
      } else if (event === "gate") {
        gate = typeof payload.reason === "string" && payload.reason.trim() ? payload.reason : "Guidance is suppressed.";
      } else if (event === "done") {
        return answer(gate !== null ? { ...payload, suppressed: true, reason: gate } : payload, 200);
      } else if (event === "error") {
        const said = typeof payload.error === "string" && payload.error.trim() ? payload.error : SSE_RUN_FAILED;
        return answer({ error: said }, 502);
      }
    }
  }
  throw new SseRunCutOff();
}
