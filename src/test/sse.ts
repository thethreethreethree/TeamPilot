/**
 * A streamed route's answer for render tests (sweep 2026-12-26): the server-sent events the briefing and chat summary
 * routes write (delta, gate, done, error), as one Response. `cut` leaves the stream open-ended with no done or error
 * event, as a connection that drops mid-run does.
 */
export function sseResponse(events: Array<[string, unknown]>, opts: { cut?: boolean } = {}): Response {
  const text = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      if (opts.cut) controller.error(new TypeError("network error"));
      else controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

/** A whole summary: one delta with the text, then done. */
export function sseSummary(text: string): Response {
  return sseResponse([["delta", { text }], ["done", {}]]);
}
