import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import sitemap from "../sitemap";

describe("sitemap", () => {
  const paths = sitemap().map((e) => new URL(e.url).pathname);

  it("lists every public page the home page links to", () => {
    for (const p of ["/", "/login", "/pitch", "/eloguard", "/help", "/security", "/status", "/privacy", "/terms"]) {
      expect(paths).toContain(p);
    }
  });

  it("lists only pages that exist, and no signed-in or install surface", () => {
    for (const p of paths) {
      const file = p === "/" ? "src/app/page.tsx" : `src/app${p}/page.tsx`;
      expect(existsSync(file), file).toBe(true);
      expect(p).not.toMatch(/^\/(dashboard|onboarding|invite|api|install|sales-coach)/);
    }
  });
});
