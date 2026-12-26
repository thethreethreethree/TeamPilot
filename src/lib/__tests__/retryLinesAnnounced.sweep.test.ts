import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Failure lines that had a Retry button but were never announced to a screen reader (sweep 2026-12-26). Each now
 * carries role="alert" on the sentence itself.
 */
const read = (p: string) => readFileSync(p, "utf8");

describe("failure lines beside a Retry button are announced", () => {
  it.each([
    ["src/app/dashboard/care/analytics/page.tsx", '<p role="alert" className="flex-1 text-xs text-red-700 dark:text-red-300">{loadError}</p>'],
    ["src/app/dashboard/chats/page.tsx", '<p role="alert" className="flex-1 text-xs text-red-300">{loadError}</p>'],
    ["src/app/dashboard/notifications/page.tsx", '<p role="alert" className="text-sm text-red-300 mb-2">{loadError}</p>'],
    ["src/components/care/ReadPhasePanel.tsx", '<p role="alert" className="flex-1 text-[11px] text-red-700 dark:text-red-300">{loadError}</p>'],
  ])("%s", (path, line) => {
    expect(read(path)).toContain(line);
  });

  it("the diagnose page announces a failed signals read, and only that hint", () => {
    const s = read("src/app/dashboard/diagnose/page.tsx");
    expect(s).toContain('<EmptyHint alert text="Couldn\'t load signals');
    expect(s.match(/<EmptyHint alert /g)?.length).toBe(1);
    expect(s).toContain('<p role={alert ? "alert" : undefined}');
  });
});
