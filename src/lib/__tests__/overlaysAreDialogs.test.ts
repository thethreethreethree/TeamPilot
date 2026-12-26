import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * A FULL-SCREEN POPUP IS A DIALOG (audit 2026-12-15).
 *
 * Four popups (capture what you learned, Ask Jeff, name this session, send check-in) covered the page with
 * `fixed inset-0` but were not dialogs: a screen reader did not announce them, and the two without useDialog ignored
 * Escape and let Tab wander onto the page behind. Every file that draws such an overlay marks a dialog
 * (role="dialog" / aria-modal, or uses <Modal> / useDialog) unless it is listed here with why it is not a popup.
 */
const NOT_A_POPUP: Record<string, string> = {
  "src/components/ui/MentionInput.tsx": "the class name appears only in a comment",
  "src/components/sales-coach/SalesCoachShell.tsx": "the product shell itself and its mobile nav backdrop, not a popup",
  "src/components/care/CareShell.tsx": "the product shell itself and its mobile nav backdrop, not a popup",
  "src/components/remote-sales/RemoteSalesShell.tsx": "the Remote Sales product shell, full screen for a Remote-Sales-only account, not a popup",
  "src/components/auth/ModuleNoAccess.tsx": "a full page shown instead of a product the account cannot open, not a popup",
  "src/components/care/mobile/CareRadialHome.tsx": "a full-screen home page and its menu click-catcher; its sheets are dialogs",
  "src/components/layout/Sidebar.tsx": "the mobile nav backdrop behind the sidebar",
  "src/app/layout.tsx": "the class name appears only in a comment",
  "src/app/dashboard/schedule/grid/page.tsx": "an invisible click-catcher that closes the export menu",
};

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const ABOVE_NOTICE = "fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)]";

describe("a full-screen popup is a dialog", () => {
  it("every file drawing a fixed inset-0 overlay marks a dialog, unless listed", () => {
    const offenders: string[] = [];
    for (const f of files(join(process.cwd(), "src"))) {
      const rel = relative(process.cwd(), f);
      if (NOT_A_POPUP[rel]) continue;
      const code = readFileSync(f, "utf8");
      // An overlay that ends above the update notice (supervisor round 60) is a full-screen popup too.
      if (!code.includes("fixed inset-0") && !code.includes(ABOVE_NOTICE)) continue;
      if (/role="(alert)?dialog"|aria-modal|<Modal\b|useDialog\(/.test(code)) continue;
      offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
  it("every listed file still draws an overlay (no stale entries)", () => {
    const stale = Object.keys(NOT_A_POPUP).filter((rel) => {
      try {
        const code = readFileSync(join(process.cwd(), rel), "utf8");
        return !code.includes("fixed inset-0") && !code.includes(ABOVE_NOTICE);
      } catch {
        return true;
      }
    });
    expect(stale).toEqual([]);
  });
});
