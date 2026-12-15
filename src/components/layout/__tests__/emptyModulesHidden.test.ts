import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Audit 2026-12-15: Bootcamp was listed under "Production" in the sidebar and the command palette, but its one area
 * (Master Sales Mind) has no materials, so a client found an empty shell that also said its content was "being
 * confirmed with the founder". It is out of the menus until it has lessons; the page itself stays reachable.
 */
const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

describe("an empty module is not in the menus", () => {
  it("the sidebar and command palette do not link Bootcamp", () => {
    expect(read("src/components/layout/Sidebar.tsx")).not.toMatch(/href: "\/dashboard\/bootcamp/);
    expect(read("src/components/layout/CommandPalette.tsx")).not.toMatch(/href: "\/dashboard\/bootcamp/);
  });
  it("the Master Sales Mind page does not mention the founder", () => {
    const rendered = read("src/app/dashboard/bootcamp/master-sales-mind/page.tsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
    expect(rendered).not.toMatch(/founder/);
  });
});
