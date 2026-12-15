import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contextsOf } from "@/lib/coach/sessionContext";

/**
 * The Sales Coach menu hint (review 2026-12-15) still told users to start "online video or in-person" sessions after
 * the module split of 2026-11-22: Sales Coach owns in-person calls only; phone and video are Remote Sales.
 */
const src = readFileSync(join(process.cwd(), "src/components/layout/Sidebar.tsx"), "utf8");
const entry = src.slice(src.indexOf('label: "Sales Coach"'), src.indexOf('label: "Remote Sales"'));

describe("the Sales Coach menu hint", () => {
  it("matches the module split: Sales Coach is in-person only", () => {
    expect(contextsOf("sales_coach")).toEqual(["in_person"]);
    expect(entry.length).toBeGreaterThan(100);
    expect(entry).not.toMatch(/online video|in-person and online|online\)/i);
    expect(entry).toMatch(/Phone and video calls are in Remote Sales/);
  });

describe("the Sales Coach sessions row hint", () => {
  it("does not describe video and phone rows the in-person list never shows", () => {
    const page = readFileSync(join(process.cwd(), "src/app/dashboard/sales-coach/sessions/page.tsx"), "utf8");
    expect(page).toMatch(/qs\.set\("context", context\); \/\/ in-person only/);
    expect(page).not.toMatch(/a video screen for video calls/);
  });
});
});
