/**
 * Review round 45 (cross-exam D2): the post-call generation runs inside routes allowed 300 s, and an engine the 40 s bound
 * abandoned keeps paying until it settles. A press used its own 60 s window to clear claims, so 125 s into such a run it
 * cleared the server's live claim as stale and paid a second time. The real aiRunClaim and onceClaims, over an in-memory
 * once_claims, with the window both sides now share.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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

import { claimServerRun, withAiRunClaim, aiRunStaleMs } from "@/lib/api/aiRunClaim";
import { SESSION_RUN_HOLDER_MAX_S } from "../sessionRunWindow";

beforeEach(() => {
  db.admin = fakeAdmin();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-26T10:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

// The press exactly as the dissect route makes it (a drift test in generateSessionArtifacts.test.ts reads the route).
const press = (paid: () => Promise<NextResponse>) =>
  withAiRunClaim({ key: "sales_dissect:s1", companyId: "co1", maxDurationSeconds: 60, label: "sales-dissect", holderMaxSeconds: SESSION_RUN_HOLDER_MAX_S }, paid);
const serverRun = () => claimServerRun({ key: "sales_dissect:s1", companyId: "co1", staleMs: aiRunStaleMs(SESSION_RUN_HOLDER_MAX_S), label: "gsa" });

describe("a post-call generation still running past the press route's own window", () => {
  it("125 s in, a press is told the run is still going and pays for nothing", async () => {
    const release = await serverRun();
    expect(release).not.toBeNull();
    vi.setSystemTime(new Date("2026-12-26T10:02:05.000Z"));
    const paid = vi.fn(async () => NextResponse.json({ dissect: { hasSignal: true } }));
    const res = await press(paid);
    expect(paid).not.toHaveBeenCalled();
    expect(res.status).toBe(409);
    await release!();
  });

  it("past the longest holder's time limit plus a minute, a dead claim is cleared and the press runs", async () => {
    // Its own hour: claim stamps never go backwards within a process, so an earlier test's later clock would carry over.
    vi.setSystemTime(new Date("2026-12-26T11:00:00.000Z"));
    await serverRun(); // never released: the run died
    vi.setSystemTime(new Date("2026-12-26T11:05:59.000Z"));
    const early = vi.fn(async () => NextResponse.json({ dissect: { hasSignal: true } }));
    expect((await press(early)).status).toBe(409);
    expect(early).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-12-26T11:06:01.000Z"));
    const paid = vi.fn(async () => NextResponse.json({ dissect: { hasSignal: true } }));
    const res = await press(paid);
    expect(paid).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
  });

  it("a press's own claim is not cleared by the server run inside the window either", async () => {
    vi.setSystemTime(new Date("2026-12-26T12:00:00.000Z"));
    let finish!: () => void;
    const pressing = press(() => new Promise<NextResponse>((r) => (finish = () => r(NextResponse.json({ ok: 1 })))));
    await Promise.resolve();
    vi.setSystemTime(new Date("2026-12-26T12:02:05.000Z"));
    expect(await serverRun()).toBeNull();
    finish();
    expect((await pressing).status).toBe(200);
  });
});
