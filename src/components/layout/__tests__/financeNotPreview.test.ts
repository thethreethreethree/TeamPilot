import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Audit 2026-12-15: Finance sat under "Design preview" with a hint telling users not to operate from it, a label from
 * 2026-06 that outlived the ledger being built (its own page says nothing in it is estimated or mocked). Marketing is
 * still the only design preview (mock data, founder decision).
 */
const read = (f: string) => readFileSync(join(process.cwd(), "src/components/layout", f), "utf8");

describe("Finance is a module, not a design preview", () => {
  it("the sidebar lists Finance before the design preview group, and only Marketing inside it", () => {
    const s = read("Sidebar.tsx");
    const preview = s.slice(s.indexOf("const designPreviewNav"), s.indexOf("export default function Sidebar"));
    expect(preview).toContain('label: "Marketing"');
    expect(preview).not.toContain('label: "Finance"');
    expect(s.indexOf('href: "/dashboard/finance"')).toBeLessThan(s.indexOf("const designPreviewNav"));
    expect(s).not.toMatch(/design preview of the future Finance/);
    // The Marketing hint once leaned on the Finance hint ("for the same reason"); it must stand on its own.
    expect(preview).not.toMatch(/same reason|as Finance/);
  });

  it("the command palette names Finance plainly and still marks Marketing", () => {
    const c = read("CommandPalette.tsx");
    expect(c).toContain('label: "Finance",');
    expect(c).toContain('label: "Marketing (design preview)"');
  });
});
