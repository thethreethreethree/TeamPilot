import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Audit 2026-12-15: the help page sent people to a bottom-right Feedback button that the app hides on every dashboard
 * page (it lives in the sidebar as "Send feedback"), and promised screenshots are attached automatically when the
 * panel only captures one on request. Pinned: the directions match the app.
 */
const help = readFileSync("src/app/help/page.tsx", "utf8");
const button = readFileSync("src/components/feedback/FeedbackButton.tsx", "utf8");

describe("help page feedback directions", () => {
  it("points at the sidebar entry, because the floating button is hidden in the app", () => {
    expect(button).toMatch(/if \(isDashboardRoute\) return null/);
    expect(help).toMatch(/Send feedback/);
    expect(help).not.toMatch(/bottom-right on most/);
  });
  it("does not promise an automatic screenshot", () => {
    expect(help).not.toMatch(/screenshots? auto-attached|auto-attaches a screenshot/);
  });
});
