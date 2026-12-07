import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_ROLES } from "@/lib/roles";

/**
 * Drift guard for the phone app's copies of database role rules (§2.2: a re-derived decision must mirror its source and
 * be tested against it). The phone (mobile/ios-app) can't import the website's code, so it keeps its own lists; this
 * test runs on every website check — which every migration change triggers — and reads both sides as text.
 *
 * Found 2026-12-07: the phone's close-topic list was still CEO/COO after close_topic moved to admin_roles() (0291), so
 * CFOs and admins never saw a Close button the database would have honoured.
 */
const root = process.cwd();
const migrations = join(root, "supabase/migrations");
const files = readdirSync(migrations).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

/** The text of the latest migration that (re)defines a function. */
function latestDefinition(fn: string): { file: string; body: string } {
  // With or without the schema prefix (0292 writes `create or replace function close_topic(`).
  const re = new RegExp(`create or replace function (public\\.)?${fn}\\s*\\(`, "i");
  const file = [...files].reverse().find((f) => re.test(readFileSync(join(migrations, f), "utf8")));
  if (!file) throw new Error(`no migration defines ${fn}`);
  const sql = readFileSync(join(migrations, file), "utf8");
  const start = sql.search(re);
  // Up to the next function definition (or the file's end): the body whatever its dollar-quote tag.
  const next = sql.slice(start + 1).search(/create or replace function/i);
  return { file, body: next < 0 ? sql.slice(start) : sql.slice(start, start + 1 + next) };
}

/** A `const NAME = [...] as const` list from a phone source file. */
function phoneList(rel: string, name: string): string[] {
  const src = readFileSync(join(root, "mobile/ios-app", rel), "utf8");
  const m = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(src);
  if (!m) throw new Error(`${name} not found in ${rel}`);
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
}

describe("phone role lists match the database", () => {
  // The function returns one literal: select array['CEO', ...]::text[].
  const literal = /array\[([^\]]*)\]/i.exec(latestDefinition("admin_roles").body)?.[1] ?? "";
  const adminRoles = [...literal.matchAll(/'([^']+)'/g)].map((x) => x[1]!);

  it("admin_roles() is the list the website uses too", () => {
    expect(adminRoles.sort()).toEqual([...ADMIN_ROLES].sort());
  });

  it("close_topic's company rule is admin_roles(), and the phone's Close button follows it", () => {
    const close = latestDefinition("close_topic");
    expect(close.body).toMatch(/role\s*=\s*any\s*\(\s*admin_roles\(\)\s*\)/i);
    expect(phoneList("src/lib/chat/close-topic.ts", "COMPANY_ROLES_THAT_MAY_CLOSE").sort()).toEqual(adminRoles.sort());
  });

  it("the phone's leader list for the AI-assisted mark is admin_roles() (the website's ADMIN_ROLES)", () => {
    expect(phoneList("src/lib/chat/ai-assisted.ts", "LEADER_COMPANY_ROLES").sort()).toEqual(adminRoles.sort());
  });

  it("every company-role list in the phone app is admin_roles() — a new copy is checked without being named here", () => {
    const found: Array<{ file: string; roles: string[] }> = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name)) {
          for (const m of readFileSync(p, "utf8").matchAll(/=\s*\[((?:\s*'[^']*'\s*,?)+)\]\s*as const/g)) {
            const roles = [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
            if (roles.some((r) => ["CEO", "CFO", "COO"].includes(r))) found.push({ file: p.replace(root + "/", ""), roles: roles.sort() });
          }
        }
      }
    };
    walk(join(root, "mobile/ios-app/src"));
    expect(found.map((f) => f.file).sort()).toEqual([
      "mobile/ios-app/src/lib/chat/ai-assisted.ts",
      "mobile/ios-app/src/lib/chat/close-topic.ts",
      "mobile/ios-app/src/lib/kpi-scope.ts",
    ]);
    for (const f of found) expect({ file: f.file, roles: f.roles }).toEqual({ file: f.file, roles: [...adminRoles].sort() });
  });
});

