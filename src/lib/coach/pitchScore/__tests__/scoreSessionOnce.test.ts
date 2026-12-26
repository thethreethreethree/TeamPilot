/**
 * Review round 50 (cross-exam). The pitch-score route claims `pitch_score:<call>` for a press, but the server's own
 * gradings (finalize, label-transcript, attribute-unlabelled, the pitch-score backfill) called scoreSession with no claim,
 * so a press during the grading after a call, or two server gradings at once, paid for the whole grading twice. They now
 * go through scoreSessionOnce, on the same key, and the press clears a stale claim by the longest holder's window. The real
 * aiRunClaim and onceClaims, over an in-memory once_claims.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

type Row = { scope: string; key: string; company_id: string; created_at: string };
function fakeAdmin() {
  const rows: Row[] = [];
  class Del {
    f: Array<(r: Row) => boolean> = [];
    eq(c: keyof Row, v: string) { this.f.push((r) => (c === "created_at" ? Date.parse(r[c]) === Date.parse(v) : r[c] === v)); return this; }
    lt(c: keyof Row, v: string) { this.f.push((r) => Date.parse(r[c]) < Date.parse(v)); return this; }
    select() { return this; }
    then(res: (x: { data: Row[]; error: null }) => unknown) {
      const gone = rows.filter((r) => this.f.every((p) => p(r)));
      for (const g of gone) rows.splice(rows.indexOf(g), 1);
      return Promise.resolve({ data: gone, error: null }).then(res);
    }
  }
  return {
    rows,
    from(t: string) {
      if (t !== "once_claims") throw new Error(`unexpected table ${t}`);
      return {
        insert: async (r: Partial<Row>) => {
          if (rows.some((x) => x.scope === r.scope && x.key === r.key)) return { error: { code: "23505", message: "duplicate" } };
          rows.push({ scope: r.scope!, key: r.key!, company_id: r.company_id!, created_at: r.created_at ?? new Date(Date.now()).toISOString() });
          return { error: null };
        },
        delete: () => new Del(),
      };
    },
  };
}

const db = vi.hoisted(() => ({ admin: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.admin }));
const grading = vi.hoisted(() => ({ finish: null as null | (() => void), calls: 0 }));
vi.mock("@/lib/coach/pitchScore/scoreSession", () => ({
  scoreSession: vi.fn(() => {
    grading.calls += 1;
    return new Promise((r) => (grading.finish = () => r({ ok: true, pitchId: "p1", alreadyScored: false })));
  }),
}));

import { scoreSessionOnce } from "../scoreSessionOnce";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { PITCH_SCORE_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

const ARGS = { sessionId: "s1", companyId: "co1", db: {} as never, skipIfScored: true };
// The press exactly as the pitch-score route makes it (the source check below reads the route).
const press = (paid: () => Promise<NextResponse>) =>
  withAiRunClaim({ key: "pitch_score:s1", companyId: "co1", maxDurationSeconds: 60, holderMaxSeconds: PITCH_SCORE_HOLDER_MAX_S, label: "pitch-score" }, paid);

beforeEach(() => {
  db.admin = fakeAdmin();
  grading.finish = null;
  grading.calls = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

describe("scoreSessionOnce", () => {
  it("a second server grading while one runs is skipped, and runs once the first has let go", async () => {
    vi.setSystemTime(new Date("2026-12-26T10:00:00.000Z"));
    const first = scoreSessionOnce(ARGS);
    await vi.waitFor(() => expect(grading.calls).toBe(1));
    expect(await scoreSessionOnce(ARGS)).toBeNull();
    expect(grading.calls).toBe(1);
    grading.finish!();
    expect(await first).toEqual({ ok: true, pitchId: "p1", alreadyScored: false });
    const third = scoreSessionOnce(ARGS);
    await vi.waitFor(() => expect(grading.calls).toBe(2));
    grading.finish!();
    expect(await third).not.toBeNull();
  });

  it("125 s into a server grading, a press is told it is still being worked on and pays for nothing", async () => {
    vi.setSystemTime(new Date("2026-12-26T11:00:00.000Z"));
    const server = scoreSessionOnce(ARGS);
    await vi.waitFor(() => expect(grading.calls).toBe(1));
    vi.setSystemTime(new Date("2026-12-26T11:02:05.000Z"));
    const paid = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await press(paid);
    expect(res.status).toBe(409);
    expect(paid).not.toHaveBeenCalled();
    grading.finish!();
    await server;
  });

  it("while a press grades, the server's grading is skipped", async () => {
    vi.setSystemTime(new Date("2026-12-26T12:00:00.000Z"));
    let done: (() => void) | null = null;
    const pressing = press(() => new Promise<NextResponse>((r) => (done = () => r(NextResponse.json({ ok: 1 })))));
    await vi.waitFor(() => expect(done).not.toBeNull());
    expect(await scoreSessionOnce(ARGS)).toBeNull();
    expect(grading.calls).toBe(0);
    (done as unknown as () => void)();
    expect((await pressing).status).toBe(200);
  });

  it("a claim left by a server grading that died is cleared only after the longest holder's window plus a minute", async () => {
    vi.setSystemTime(new Date("2026-12-26T13:00:00.000Z"));
    void scoreSessionOnce(ARGS); // never finishes: the run died
    await vi.waitFor(() => expect(grading.calls).toBe(1));
    vi.setSystemTime(new Date("2026-12-26T13:05:59.000Z"));
    const early = vi.fn(async () => NextResponse.json({ ok: true }));
    expect((await press(early)).status).toBe(409);
    expect(early).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-12-26T13:06:01.000Z"));
    const paid = vi.fn(async () => NextResponse.json({ ok: true }));
    expect((await press(paid)).status).toBe(200);
    expect(paid).toHaveBeenCalledTimes(1);
  });
});

describe("every grading of a call takes the pitch_score claim (source check)", () => {
  const API = path.join(process.cwd(), "src/app/api");
  const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");
  function routes(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === "__tests__" ? [] : routes(p);
      return e.name === "route.ts" ? [p] : [];
    });
  }
  const rel = (f: string) => path.relative(process.cwd(), f).split(path.sep).join("/");
  const HOLDERS = [
    "src/app/api/coach/sales-session/[id]/finalize/route.ts",
    "src/app/api/coach/sales-session/[id]/label-transcript/route.ts",
    "src/app/api/coach/sales-session/[id]/attribute-unlabelled/route.ts",
    "src/app/api/coach/sales-session/pitch-score/backfill/route.ts",
  ];

  it("only the pitch-score route calls scoreSession directly, inside its claim; every other route goes through scoreSessionOnce", () => {
    const all = routes(API);
    const direct = all.filter((f) => /\bscoreSession\(/.test(readFileSync(f, "utf8"))).map(rel);
    expect(direct).toEqual(["src/app/api/coach/sales-session/pitch-score/route.ts"]);
    const once = all.filter((f) => /\bscoreSessionOnce\(/.test(readFileSync(f, "utf8"))).map(rel).sort();
    expect(once).toEqual([...HOLDERS].sort());
  });

  it("every holder fits the shared window, and the press clears a stale claim by it", () => {
    for (const h of HOLDERS) {
      const max = Number(/export const maxDuration = (\d+)/.exec(read(h))?.[1]);
      expect(max, h).toBeGreaterThan(0);
      expect(max, h).toBeLessThanOrEqual(PITCH_SCORE_HOLDER_MAX_S);
    }
    expect(read("src/app/api/coach/sales-session/pitch-score/route.ts")).toMatch(
      /withAiRunClaim\(\{ key: pitchScoreRunKey\(body\.sessionId\), [^\n]*holderMaxSeconds: PITCH_SCORE_HOLDER_MAX_S,/,
    );
  });
});
