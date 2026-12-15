import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The public Eloguard page is held to what was agreed for it (2026-12-15): it never names the client the build was
 * made for, never offers the package (that is behind sign-in), and claims nothing that wasn't verified — no counts of
 * users, ratings, prices, certifications, store listing or "100%".
 */
const ROOT = process.cwd();
// What the page says and serves; its own doc comment (which names what it must not claim) is left out.
const PAGE = readFileSync(join(ROOT, "src/app/eloguard/page.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const PUBLIC_FILES = readdirSync(join(ROOT, "public/eloguard"));
const CLIENT = /frendz|hostel|el nido|bookboost/i;

describe("/eloguard (public)", () => {
  it("never names the client, in the page or in the pictures it serves", () => {
    expect(PAGE).not.toMatch(CLIENT);
    for (const f of PUBLIC_FILES) expect(f).not.toMatch(CLIENT);
  });

  it("serves only pictures it uses, and uses only pictures it serves", () => {
    const used = [...PAGE.matchAll(/"\/eloguard\/([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(used)).toEqual(new Set(PUBLIC_FILES));
  });

  it("offers no download", () => {
    expect(PAGE).not.toMatch(/\.zip|\/api\/eloguard|download=|\bdownload\b\s*[>{]/i);
  });

  it("never says nothing leaves the computer, since 0.3.0 can ask for an AI second opinion", () => {
    expect(PAGE).not.toMatch(/nothing leaves|no server|entirely on each computer/i);
    expect(PAGE).toMatch(/AI second opinion/);
  });

  it("claims nothing that wasn't verified", () => {
    expect(PAGE).not.toMatch(/100\s*%|\d[\d,]*\+?\s*(users|customers|companies|installs)|rating|★|\$\s*\d|certified|SOC ?2|ISO ?27001|available (in|on) the Chrome Web Store|testimonial/i);
  });
});
