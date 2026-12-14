import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `getFile` must stay RLS-bound (cross-tenant file-bytes leak guard — A30).
 *
 * /api/files/[id] signs a storage download URL with the ADMIN client (signAssetUrl bypasses RLS for the
 * URL's TTL). Its ONLY access control is that `getFile(id)` returns null for a file the caller cannot
 * SELECT — which holds ONLY while getFile uses the RLS-bound user client (createClient). The route's own
 * comment warns: "If getFile is ever switched to the admin client, this silently becomes a cross-tenant
 * file-bytes leak (any authenticated user GETs any file id and receives a signed URL)." That was a
 * comment-only invariant; this pins it. files.ts legitimately uses createAdminClient elsewhere
 * (createFileRecord), so this is scoped to the getFile and readFile function bodies specifically.
 */
const here = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(join(here, "../files.ts"), "utf8");

/** The body of a top-level function (exported or not), up to the next top-level declaration. */
function bodyOf(name: string): string {
  const lines = SRC.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^(export\\s+)?(async\\s+)?function\\s+${name}\\b`).test(l));
  if (start < 0) return "";
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^(export\s|async\s+function\s|function\s|\/\*\*)/.test(lines[i]!)) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

describe("getFile stays RLS-bound (files/[id] signed-URL access control)", () => {
  // getFile delegates its read to readFile (2026-12-14: so a failed read throws while a missing row stays null).
  // The guard follows the read: getFile must go through readFile, and readFile must use the user client.
  const getFile = bodyOf("getFile");
  const readFile = bodyOf("readFile");

  it("both functions are found (the guard is anchored)", () => {
    expect(getFile).toMatch(/getFile/);
    expect(readFile).toMatch(/readFile/);
  });

  it("getFile reads through readFile and nothing else", () => {
    expect(getFile).toMatch(/\breadFile\(/);
    expect(getFile).not.toMatch(/\.from\(/);
  });

  it("readFile uses the RLS-bound user client (createClient)", () => {
    expect(readFile).toMatch(/\bcreateClient\b/);
  });

  it("neither uses the admin client (createAdminClient bypasses RLS → cross-tenant file-bytes leak)", () => {
    expect(getFile).not.toMatch(/\bcreateAdminClient\b/);
    expect(readFile).not.toMatch(/\bcreateAdminClient\b/);
  });
});
