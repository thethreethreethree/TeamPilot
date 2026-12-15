import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Audit 2026-12-15: settings pages a client's manager reads told them to set env vars and edit .env.local (which only
 * EloState's operators can do), cited internal amendment numbers (AMD-003), build-plan stages (State B, Phase 6) and
 * migrations by number. Pinned: those pages carry none of it in what they render.
 */
const PAGES = [
  "src/app/dashboard/settings/page.tsx",
  "src/app/dashboard/care/settings/widget/page.tsx",
  "src/app/dashboard/care/settings/account/page.tsx",
  "src/app/dashboard/finance/page.tsx",
  "src/app/dashboard/diagnose/page.tsx",
  "src/app/dashboard/page.tsx",
  "src/app/dashboard/search/page.tsx",
  "src/app/dashboard/admin/asset-readout/page.tsx",
  "src/components/layout/Sidebar.tsx",
];
const JARGON = /\.env\.local|env vars?\b|_API_KEY|CARE_EMAIL_|CARE_INBOUND_|AMD-\d{3}|State B\b|Phase 6\b|migration \d{3,4}|atomically inserted|Service-role keys|use env default|the founder verifies|founder's daily|founder red-pen|hammer the API|Debounced \d/;

/** The file with comments removed, so only rendered text and code remain. */
function rendered(src: string): string {
  return src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
}

describe("client settings copy", () => {
  for (const p of PAGES) {
    it(`${p} shows no operator or build-plan jargon`, () => {
      const lines = rendered(readFileSync(p, "utf8")).split("\n")
        // The demo-mode notice only renders where no database is configured, which is never a client's deployment.
        .filter((l) => !/process\.env|isDemo|supabaseEnabled|Demo mode|What you see is the design/.test(l));
      expect(lines.filter((l) => JARGON.test(l))).toEqual([]);
    });
  }
});
