import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Purging the bytes of long-deleted files (audit 2026-06-26 C1). Hard to reverse, so pinned: admins only, the admin's
 * own company only, a dry run unless ?confirm=true, and never anything deleted fewer than 7 days ago.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = { current: { userId: "u1", companyId: "c1", isAdmin: true } as null | { userId: string; companyId: string; isAdmin: boolean } };
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => auth.current) }));
const removed: string[] = [];
vi.mock("@/lib/storage/assets", () => ({ deleteAssetBytes: vi.fn(async (p: string) => { removed.push(p); return true; }) }));
const filters: Array<[string, ...unknown[]]> = [];
const one = [{ id: "f1", storage_path: "c1/a.pdf", deprecated_at: "2026-01-01T00:00:00Z" }];
const rows = vi.hoisted(() => ({ current: [] as Array<{ id: string; storage_path: string; deprecated_at: string }> }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q = {
      from: () => q,
      select: () => q,
      eq: (...a: unknown[]) => { filters.push(["eq", ...a]); return q; },
      not: () => q,
      lt: (...a: unknown[]) => { filters.push(["lt", ...a]); return q; },
      gt: (...a: unknown[]) => { filters.push(["gt", ...a]); return q; },
      order: (...a: unknown[]) => { filters.push(["order", ...a]); return q; },
      limit: async (n: number) => ({ data: rows.current.slice(0, n), error: null }),
    };
    return q;
  },
}));

import { POST } from "../route";

const call = (qs = "") => POST(new NextRequest(`http://x/api/admin/files/storage-sweep${qs}`, { method: "POST" }));

beforeEach(() => {
  auth.current = { userId: "u1", companyId: "c1", isAdmin: true };
  removed.length = 0;
  filters.length = 0;
  rows.current = one;
});

describe("POST /api/admin/files/storage-sweep", () => {
  it("refuses a signed-out caller and a non-admin", async () => {
    auth.current = null;
    expect((await call("?confirm=true")).status).toBe(401);
    auth.current = { userId: "u1", companyId: "c1", isAdmin: false };
    expect((await call("?confirm=true")).status).toBe(403);
    expect(removed).toEqual([]);
  });
  it("is a dry run without confirm, scoped to the admin's company", async () => {
    const res = await call();
    const j = await res.json();
    expect(j.dryRun).toBe(true);
    expect(j.candidateCount).toBe(1);
    expect(removed).toEqual([]);
    expect(filters).toContainEqual(["eq", "company_id", "c1"]);
  });
  it("never reaches back fewer than 7 days, whatever is asked", async () => {
    const before = Date.now();
    const j = await (await call("?days=1")).json();
    expect(j.retentionDays).toBe(7);
    const cutoff = Date.parse(String(filters.find((f) => f[0] === "lt")?.[2]));
    expect(before - cutoff).toBeGreaterThanOrEqual(7 * 86_400_000 - 1000);
  });
  it("a bad days value falls back to 90", async () => {
    expect((await (await call("?days=abc")).json()).retentionDays).toBe(90);
  });
  it("confirm purges the bytes and reports the count", async () => {
    const j = await (await call("?confirm=true")).json();
    expect(j.dryRun).toBe(false);
    expect(j.purged).toBe(1);
    expect(removed).toEqual(["c1/a.pdf"]);
  });
  it("a full batch says where the next starts, and ?after= resumes past it in id order (review 2026-12-20)", async () => {
    const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    rows.current = Array.from({ length: 1000 }, (_, i) => ({ id: id(i), storage_path: `c1/${i}.pdf`, deprecated_at: "2026-01-01T00:00:00Z" }));
    const j = await (await call()).json();
    expect(j.next).toBe(id(999));
    expect(filters).toContainEqual(["order", "id", { ascending: true }]);
    filters.length = 0;
    rows.current = one;
    const k = await (await call(`?after=${id(999)}`)).json();
    expect(filters).toContainEqual(["gt", "id", id(999)]);
    expect(k.next).toBeNull();
  });
  it("a malformed cursor is refused before anything is read", async () => {
    expect((await call("?after=nope")).status).toBe(400);
    expect(removed).toEqual([]);
  });
});
