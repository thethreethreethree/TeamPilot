import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Public page metadata (2026-12-10 audit, read on the live site).
 * 1. The root layout must not set a canonical URL: Next.js passes it to every page, and production had /privacy,
 *    /terms, /security, /help, /status and /login all naming the homepage as their original.
 * 2. The root title template appends " · ELOSTATE"; a page title that already ends with the brand showed it twice
 *    in the browser tab ("Privacy — ELOSTATE · ELOSTATE"). Such a title must be { absolute: ... } or drop the brand.
 */
const APP = join(__dirname, "..");
const read = (p: string) => readFileSync(join(APP, p), "utf8");

function metadataFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "__tests__" || name === "api" || name === "dashboard") continue;
    if (statSync(p).isDirectory()) metadataFiles(p, out);
    else if (/^(page|layout)\.tsx$/.test(name) && p !== join(APP, "layout.tsx")) out.push(p);
  }
  return out;
}

describe("public page metadata", () => {
  it("the root layout sets no canonical; the homepage sets its own", () => {
    expect(read("layout.tsx")).not.toMatch(/alternates:\s*\{\s*canonical/);
    expect(read("page.tsx")).toMatch(/alternates:\s*\{\s*canonical:\s*"\/"\s*\}/);
  });

  it("the root layout gives every page a share image (og and twitter)", () => {
    const src = read("layout.tsx");
    expect(src).toMatch(/openGraph:\s*\{[\s\S]*?images:\s*\[\{\s*url:\s*"\/og-home\.png"/);
    expect(src).toMatch(/twitter:\s*\{[\s\S]*?images:\s*\["\/og-home\.png"\]/);
  });

  it("a page that sets its own openGraph also names an image (its block replaces the layout's)", () => {
    const missing = metadataFiles(APP).filter((f) => {
      const src = readFileSync(f, "utf8");
      return /openGraph:\s*\{/.test(src) && !/images:/.test(src);
    });
    expect(missing.map((f) => f.slice(APP.length + 1))).toEqual([]);
  });

  it("the root title template appends the brand", () => {
    expect(read("layout.tsx")).toContain('template: "%s · ELOSTATE"');
  });

  it("no templated page title already carries the brand", () => {
    const offenders: string[] = [];
    for (const f of metadataFiles(APP)) {
      const src = readFileSync(f, "utf8");
      // A plain string title (not { absolute }) that mentions the brand gets it twice.
      for (const m of src.matchAll(/^\s*title:\s*"([^"]*)"/gm)) {
        const inMetadataRoot = !/openGraph|twitter/.test(src.slice(Math.max(0, m.index! - 200), m.index!));
        if (inMetadataRoot && /ELOSTATE|Elostate|EloState/.test(m[1]!) && !/robots:\s*\{\s*index:\s*false/.test(src)) {
          offenders.push(`${f.slice(APP.length + 1)}: ${m[1]}`);
        }
      }
    }
    // The homepage (app/page.tsx) is outside this scan: a template does not apply in the segment that defines it,
    // and production shows its title once.
    expect(offenders).toEqual([]);
  });
});
