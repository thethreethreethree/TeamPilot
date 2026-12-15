import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Readers that COUNT or LIST a rep's calls leave out recorded meetings and huddles (2026-12-15). A meeting is a video
 * session too (0237), so a read by channel alone counted a team meeting as a call: in yesterday's numbers, the
 * coaching metrics, the activity feed, usage, tracker coverage and adoption, the calendar and the first-call step.
 * Each read below must carry the sales-only filter; a new reader of the same shape belongs on this list.
 */
const READERS = [
  "src/app/api/coach/remote/day/route.ts",
  "src/app/api/coach/remote/coaching-metrics/route.ts",
  "src/app/api/coach/remote/activity/route.ts",
  "src/app/api/coach/remote/usage/route.ts",
  "src/app/api/coach/remote/coverage/route.ts",
  "src/lib/coach/remote/adoptionRead.ts",
  "src/app/api/coach/remote/calendar/route.ts",
  "src/app/api/coach/remote/getting-started/route.ts",
];

describe("call counts are sales calls only", () => {
  for (const f of READERS) {
    it(f, () => {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      expect(src).toMatch(/\.not\("session_kind", "in", (NON_SALES_IN|`\(\$\{NON_SALES_KINDS\.join\(","\)\}\)`)\)/);
    });
  }
});
