import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Review round 47: the per-call Ask clears a claim on its key as stale only after the cross-call Ask's window, because
 * that route holds the same key and runs longer. The ask-coach route names that window as a literal (holderMaxSeconds),
 * and the call page holds a busy answer for it (ASK_HOLDER_MAX_S), so each is read against the cross-call route's own
 * maxDuration: if the cross-call Ask's time changes, a press would clear a live claim and pay twice.
 */
const read = (p: string) => readFileSync(p, "utf8");
const num = (src: string, re: RegExp) => Number(src.match(re)?.[1]);

describe("the per-call Ask's holder window is the cross-call Ask's maxDuration", () => {
  const remoteAsk = num(read("src/app/api/coach/remote/ask/route.ts"), /^export const maxDuration = (\d+);/m);
  const askCoach = read("src/app/api/coach/sales-session/[id]/ask-coach/route.ts");
  it("the ask-coach route's holderMaxSeconds", () => {
    expect(remoteAsk).toBeGreaterThan(0);
    expect(num(askCoach, /holderMaxSeconds: (\d+)/)).toBe(remoteAsk);
  });
  it("the call page's ASK_HOLDER_MAX_S and ASK_MAX_S", () => {
    const tools = read("src/components/sales-coach/SessionCoachTools.tsx");
    expect(num(tools, /const ASK_HOLDER_MAX_S = (\d+);/)).toBe(remoteAsk);
    expect(num(tools, /const ASK_MAX_S = (\d+);/)).toBe(num(askCoach, /^export const maxDuration = (\d+);/m));
  });
});
