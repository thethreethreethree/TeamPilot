import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * classifyFile must prove the caller may change the file even when the request sets no file field (review
 * 2026-12-17). Before, a non-uploader non-admin sending only empty lists got the unchanged file back as success:
 * the join-row deletes matched nothing under row security, which is no error. Now the current title is re-saved,
 * so the database's own update rule decides, and a refusal returns null before any join row is touched.
 */
vi.mock("server-only", () => ({}));
const calls: string[] = [];
let mayUpdate = true;
const chain = (table: string, op: string) => {
  const result =
    op === "update" ? { data: mayUpdate ? { id: "f1" } : null, error: null }
    : op === "select" ? { data: { title: "Q3 plan", id: "f1" }, error: null }
    : { data: null, error: null };
  const c: Record<string, unknown> = {};
  for (const k of ["eq", "in", "is", "not", "select", "order", "limit"]) c[k] = () => c;
  c.maybeSingle = async () => result;
  c.single = async () => result;
  c.then = (res: (v: unknown) => void) => res(result);
  calls.push(`${table}.${op}`);
  return c;
};
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: (t: string) => ({
      select: () => chain(t, "select"),
      update: (patch: unknown) => (calls.push(`patch:${JSON.stringify(patch)}`), chain(t, "update")),
      delete: () => chain(t, "delete"),
      insert: () => chain(t, "insert"),
    }),
  })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { classifyFile } from "@/lib/data/files";

const empty = { fileId: "f1", departmentIds: [], taskIds: [], tags: [] };

beforeEach(() => {
  calls.length = 0;
  mayUpdate = true;
});

describe("classifyFile authority with no file field", () => {
  it("answers denied for a caller the update rule refuses, before touching any join row", async () => {
    mayUpdate = false;
    expect(await classifyFile(empty)).toBe("denied");
    expect(calls.filter((c) => c.endsWith(".delete") || c.endsWith(".insert"))).toEqual([]);
  });

  it("re-saves the current title so the update rule runs", async () => {
    await classifyFile(empty);
    expect(calls).toContain('patch:{"title":"Q3 plan"}');
  });

  it("an allowed caller clearing the lists goes on to the join rows", async () => {
    await classifyFile(empty);
    expect(calls).toContain("file_departments.delete");
  });

  it("a request that sets a field uses it, not the stored title", async () => {
    await classifyFile({ ...empty, title: "New name" });
    expect(calls).toContain('patch:{"title":"New name"}');
    expect(calls).not.toContain('patch:{"title":"Q3 plan"}');
  });
});
