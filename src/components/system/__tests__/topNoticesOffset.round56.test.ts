import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

/**
 * Cross-exam round 56: the fixed notice bar (TopNotices, z-90) lay over the TopBar's Open menu button, the sidebar's
 * Collapse button and the top of every full-window shell. Each of them now starts below the bar's height, which TopNotices
 * keeps in --top-notices-h (0px with no line showing). jsdom does no layout, so this pins the offsets in the source.
 */
const VAR = "var(--top-notices-h,0px)";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const cases: Array<[string, RegExp]> = [
  ["src/components/layout/Sidebar.tsx", /fixed left-0 top-\[var\(--top-notices-h,0px\)\] h-\[calc\(100dvh-var\(--top-notices-h,0px\)-var\(--update-banner-h,0px\)\)\] w-64/], // less the update banner (supervisor round 59)
  ["src/components/layout/Sidebar.tsx", /fixed left-0 top-\[var\(--top-notices-h,0px\)\] h-\[calc\(100vh-var\(--top-notices-h,0px\)\)\] w-12/],
  ["src/app/dashboard/layout.tsx", /pt-\[var\(--top-notices-h,0px\)\]/],
  ["src/components/care/CareShell.tsx", /fixed inset-0 z-\[60\] top-\[var\(--top-notices-h,0px\)\] bottom-\[var\(--update-banner-h,0px\)\] flex h-\[calc\(100dvh-var\(--top-notices-h,0px\)-var\(--update-banner-h,0px\)\)\]/], // and the update banner (cross-exam round 60)
  ["src/components/sales-coach/SalesCoachShell.tsx", /fixed inset-0 z-\[60\] top-\[var\(--top-notices-h,0px\)\]/],
  ["src/components/remote-sales/RemoteSalesShell.tsx", /fixed inset-0 z-\[60\] top-\[var\(--top-notices-h,0px\)\]/],
  ["src/components/care/mobile/CareRadialHome.tsx", /fixed inset-0 z-\[60\] top-\[var\(--top-notices-h,0px\)\]/],
  ["src/components/auth/ModuleNoAccess.tsx", /fixed inset-0 z-\[60\] top-\[var\(--top-notices-h,0px\)\]/],
];

describe("top-pinned surfaces start below the notice bar", () => {
  // Review round 57: <main> (overflow-x-hidden, so its own scroll container) is padded by the bar, and a sticky TopBar
  // counts its offset from below that padding; a TopBar offset as well sat one bar lower and covered the page's top.
  it("the TopBar is offset once: by main's padding, never by its own sticky top", () => {
    const top = read("src/components/layout/TopBar.tsx");
    expect(top).toMatch(/sticky top-0 z-30/);
    expect(top).not.toContain("top-notices-h");
  });
  for (const [file, re] of cases) it(`${file} ${re.source.slice(0, 40)}…`, () => expect(read(file)).toMatch(re));
  it("every full-window z-60 root in src/components offsets itself", () => {
    const hits = execSync("git grep -n 'fixed inset-0 z-\\[60\\]' -- 'src/components/*.tsx' 'src/components/**/*.tsx' 'src/app/**/*.tsx'", { encoding: "utf8" })
      .split("\n").filter((l) => l && /className=/.test(l) && !l.includes(VAR));
    expect(hits).toEqual([]);
  });
});
