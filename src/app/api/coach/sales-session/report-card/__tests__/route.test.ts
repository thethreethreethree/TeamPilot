import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/report-card — Pitch Performance data.
 *
 * The one behavior these tests pin is the honesty fix (audit 2026-08-19): the pitch read now captures its error
 * and returns a real 500, instead of swallowing it and returning 200 with pitches:[] — which read as a false
 * "no pitches" and made a rep think their recordings vanished (the pitch_analyses(summary) join enlarged the
 * failure surface). A regression that drops the `if (pitchErr)` guard fails the first test.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { GET } from "../route";

function fakeSb(opts: { user?: { id: string } | null; pitches?: unknown[]; pitchErr?: unknown; statsRows?: unknown[] }) {
  const { user = { id: "u1" }, pitches = [], pitchErr = null, statsRows = [] } = opts;
  return {
    auth: { getUser: async () => ({ data: { user } }) },
    from: (table: string) => {
      // The route reads ONLY `pitches` — the list (limit) and, when the list is full, the 30-day stats (range).
      // An unexpected table is a real regression, so throw.
      if (table === "pitches") {
        let n: number | null = null;
        let from = 0;
        let to = 0;
        let paged = false;
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "gte", "order"]) q[m] = () => q;
        q.limit = (k: number) => ((n = k), q);
        q.range = (f: number, t: number) => ((paged = true), (from = f), (to = t), q);
        q.then = (resolve: (v: unknown) => void) =>
          resolve(paged ? { data: statsRows.slice(from, to + 1), error: null } : { data: n === null ? pitches : pitches.slice(0, n), error: pitchErr });
        return q;
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

// The route no longer reads a period param (the pitch list was never period-scoped); an empty query is faithful.
function req() {
  return { nextUrl: { searchParams: new URLSearchParams() } } as unknown as Parameters<typeof GET>[0];
}

beforeEach(() => vi.clearAllMocks());

describe("report-card route — honest pitch-read failure", () => {
  it("a pitch read ERROR returns 500, not a false 200-with-empty-pitches", async () => {
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      fakeSb({ pitchErr: { message: "relation error" } }),
    );
    const res = await GET(req());
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBeTruthy();
    expect(json.pitches).toBeUndefined(); // must NOT hand back an empty list as if it were real
  });

  it("a successful read returns 200 with the pitches + their after-pitch summary", async () => {
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      fakeSb({
        pitches: [
          {
            id: "p1",
            name: "Blue door",
            status: "complete",
            recorded_at: "2026-08-19T15:00:00Z",
            door_knocks: { outcome: "sold" },
            pitch_analyses: { summary: "Strong open, rushed the close." },
          },
        ],
      }),
    );
    const res = await GET(req());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.pitches).toHaveLength(1);
    expect(json.pitches[0].outcome).toBe("sold");
    expect(json.pitches[0].summary).toBe("Strong open, rushed the close.");
  });

  it("401 when unauthenticated", async () => {
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(fakeSb({ user: null }));
    expect((await GET(req())).status).toBe(401);
  });
});

describe("report-card route — a full list (review 2026-12-20)", () => {
  const fs = { v: 1, objections: 0, closeAttempts: 0 };
  const row = (i: number) => ({
    id: `p${i}`,
    name: "n",
    status: "complete",
    recorded_at: new Date(Date.now() - 1000 * i).toISOString(),
    door_knocks: { outcome: "sold" },
    pitch_analyses: { summary: "s", field_stats: null },
  });
  it("says the list is capped and averages the whole 30 days, not just the newest 200", async () => {
    const pitches = Array.from({ length: 200 }, (_, i) => row(i));
    const statsRows = Array.from({ length: 250 }, () => ({ pitch_analyses: { field_stats: fs } }));
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(fakeSb({ pitches, statsRows }));
    const res = await GET(req());
    const json = await res.json();
    expect(json.capped).toBe(true);
    expect(json.pitches).toHaveLength(200);
    expect(json.doorStats?.pitches).toBe(250);
  });
  it("a short list is not capped", async () => {
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(fakeSb({ pitches: [row(1)] }));
    const json = await (await GET(req())).json();
    expect(json.capped).toBe(false);
  });
});
