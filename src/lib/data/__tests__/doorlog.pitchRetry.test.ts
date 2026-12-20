import { describe, it, expect, vi } from "vitest";

/**
 * A retried pitch keeps its stored state (review 2026-12-20). A retry that hit the existing pitch handed the worker a
 * fresh row (attempts 0, this request's audio), so the lease reset the attempt count and the ceiling never tripped.
 * Now createPitch returns the stored row, and the lease only wins on the attempt count the caller read.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { claimPitchForProcessing, createPitch } from "../doorlog";

type Row = Record<string, unknown>;

/** One-table store that honors eq / lte / in filters on update and select. */
function store(rows: Row[], insertError: { message: string } | null = null) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) },
    from() {
      const filters: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      let inserting = false;
      const run = () => {
        if (inserting) return { data: null, error: insertError };
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: hit, error: null };
      };
      const q: Record<string, unknown> = {
        insert() { inserting = true; return q; },
        update(p: Row) { patch = p; return q; },
        select() { return q; },
        eq(k: string, v: unknown) { filters.push((r) => r[k] === v); return q; },
        lte(k: string, v: string) { filters.push((r) => String(r[k]) <= v); return q; },
        in(k: string, vs: unknown[]) { filters.push((r) => vs.includes(r[k])); return q; },
        maybeSingle: async () => { const { data, error } = run(); return { data: data ? data[0] ?? null : null, error }; },
        then(res: (v: unknown) => unknown) { return Promise.resolve(run()).then(res); },
      };
      return q;
    },
  };
}

const due = () => ({ id: "p1", knock_id: "k1", attempts: 2, status: "transcribing", run_after: "2000-01-01T00:00:00Z", audio_path: "co1/first.webm", created_at: "2026-12-19T10:00:00Z" });

describe("claimPitchForProcessing", () => {
  it("wins on the attempt count it read and advances it", async () => {
    const rows = [due()];
    vi.mocked(createAdminClient).mockReturnValue(store(rows) as never);
    expect(await claimPitchForProcessing("p1", 2)).toEqual({ won: true, attempts: 3 });
    expect(rows[0]!.attempts).toBe(3);
  });
  it("a stale count loses and never resets the stored attempts", async () => {
    const rows = [due()];
    vi.mocked(createAdminClient).mockReturnValue(store(rows) as never);
    expect((await claimPitchForProcessing("p1", 0)).won).toBe(false);
    expect(rows[0]!.attempts).toBe(2);
  });
});

describe("createPitch on a retry", () => {
  it("returns the stored row, not this request's values", async () => {
    const db = store([due()], { message: "duplicate key" });
    const out = await createPitch({ db: db as never, knockId: "k1", companyId: "co1", name: "x", audioPath: "co1/second.webm", durationMs: null });
    expect(out).toEqual({ id: "p1", stored: { audio_path: "co1/first.webm", status: "transcribing", attempts: 2, created_at: "2026-12-19T10:00:00Z" } });
  });
});
