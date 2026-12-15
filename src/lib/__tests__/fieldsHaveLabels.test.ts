import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Audit 2026-12-15: 124 text fields across the app had only a placeholder to name them (the staff roster, finance line
 * items, the invite email, the C.A.R.E reply intent…). A placeholder disappears once something is typed and screen
 * readers read it unreliably, so the field had no name. Each now carries an aria-label (or sits in a <label>, or has an
 * id a label points at). Pinned: no input, textarea or select in a client screen goes unnamed.
 *
 * Exempt: the shared primitives that spread their caller's props (the caller names them), and the staff-only CRM.
 */
const EXEMPT = [
  "src/components/ui/Field.tsx",
  "src/components/ui/PasswordInput.tsx",
  "src/components/ui/MentionInput.tsx",
  "src/app/dashboard/admin/crm/",
];
const TAG = /<(input|textarea|select)\b((?:[^>"{}]|"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\})*)\/?>/g;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "__tests__" || p.startsWith("src/app/api")) continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("every field has a name", () => {
  it("no client-screen input, textarea or select relies on a placeholder alone", () => {
    const unnamed: string[] = [];
    for (const f of [...walk("src/components"), ...walk("src/app")]) {
      if (EXEMPT.some((e) => f.startsWith(e))) continue;
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(TAG)) {
        const attrs = m[2] ?? "";
        if (/type="(hidden|submit|button|file|checkbox|radio)"/.test(attrs)) continue;
        if (/aria-hidden="true"|aria-label|aria-labelledby|\bid=|title=|\{\.\.\./.test(attrs)) continue;
        const before = src.slice(Math.max(0, (m.index ?? 0) - 600), m.index);
        if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) continue;
        unnamed.push(`${f}:${src.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(unnamed).toEqual([]);
  });
});
