import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Vendor-CRM gate-coverage guard (past-CRITICAL class — 0089).
 *
 * The CRM back-office was once open to any customer admin (RLS-only audits miss service-role routes;
 * the fix was the shared `requireVendorAdmin` gate). That gate's logic is unit-tested (vendorAuth.test.ts),
 * and every current admin/crm route consumes it correctly. The remaining risk is a FUTURE route added under
 * admin/crm/ that forgets the gate entirely — reopening the exact critical hole. This pins the necessary
 * condition: every route.ts under app/api/admin/crm MUST reference `requireVendorAdmin`. It is a coarse
 * backstop (it does not prove each HTTP method gates — that stays a review concern), but it makes the gross
 * "new CRM route with NO gate" case fail CI instead of shipping silently.
 */
const here = dirname(fileURLToPath(import.meta.url));
const CRM_DIR = join(here, ".."); // src/app/api/admin/crm

function routeFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "__tests__") continue;
      routeFiles(full, acc);
    } else if (entry === "route.ts") {
      acc.push(full);
    }
  }
  return acc;
}

describe("every admin/crm route is gated by requireVendorAdmin (past-critical 0089)", () => {
  const files = routeFiles(CRM_DIR);

  it("finds the admin/crm route set (non-empty — the scan works)", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("no admin/crm route.ts omits the vendor gate", () => {
    const ungated = files
      .filter((f) => !readFileSync(f, "utf8").includes("requireVendorAdmin"))
      .map((f) => relative(CRM_DIR, f).replace(/\\/g, "/"));
    expect(
      ungated,
      `admin/crm route missing requireVendorAdmin (reopens the 0089 critical hole — customer admin reaching vendor CRM):\n  ${ungated.join("\n  ")}`
    ).toEqual([]);
  });
});

/**
 * Per handler (review 2026-12-17): the file-level check above passes a route whose GET gates and whose POST does not.
 * Every exported HTTP handler in admin/crm and admin/ai-cost must call requireVendorAdmin, directly or through a local
 * helper that does, before anything else can run. ai-cost is in scope because it is the same vendor-only back office.
 */
const AI_COST_DIR = join(here, "..", "..", "ai-cost");

function handlers(src: string): Array<{ method: string; body: string }> {
  const out: Array<{ method: string; body: string }> = [];
  const re = /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = src.indexOf("{", src.indexOf(")", m.index));
    // skip the parameter type annotation braces: find the body brace after the closing paren of the signature
    const sigEnd = src.indexOf(") {", m.index);
    if (sigEnd !== -1) i = sigEnd + 2;
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}" && --depth === 0) break;
    }
    out.push({ method: m[1]!, body: src.slice(i, j) });
  }
  return out;
}

function gateHelpers(src: string): string[] {
  // A helper's text runs from its declaration to the next top-level declaration — robust to return types with braces.
  const starts: Array<{ name: string; at: number }> = [];
  const re = /^(?:async\s+)?function\s+(\w+)|^const\s+(\w+)\s*=\s*async\b/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) starts.push({ name: (m[1] ?? m[2])!, at: m.index });
  const tops = [...src.matchAll(/^(?:export\s|async\s+function\s|function\s|const\s)/gm)].map((x) => x.index!);
  return starts
    .filter(({ at }) => {
      const end = tops.find((t) => t > at) ?? src.length;
      return /requireVendorAdmin\(/.test(src.slice(at, end));
    })
    .map(({ name }) => name);
}

describe("every vendor back-office HTTP handler calls the vendor gate", () => {
  const files = [...routeFiles(CRM_DIR), ...routeFiles(AI_COST_DIR)];

  it("finds handlers to check (the scan works)", () => {
    expect(files.flatMap((f) => handlers(readFileSync(f, "utf8"))).length).toBeGreaterThan(5);
  });

  it("no handler skips requireVendorAdmin", () => {
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const helpers = gateHelpers(src);
      for (const h of handlers(src)) {
        const gated = /requireVendorAdmin\(/.test(h.body) || helpers.some((n) => new RegExp(`\\b${n}\\(`).test(h.body));
        if (!gated) missing.push(`${relative(join(here, "..", ".."), f).replace(/\\/g, "/")} ${h.method}`);
      }
    }
    expect(missing, `vendor handler without requireVendorAdmin:\n  ${missing.join("\n  ")}`).toEqual([]);
  });
});
