import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: vi.fn() }));
// The run claim (sweep 2026-12-26), as a stand-in that holds a key while its run is going, as once_claims does.
const claims = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>() }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      claims.keys.push(a.key);
      if (claims.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claims.live.add(a.key);
      try {
        return await run("won");
      } finally {
        claims.live.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => true) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
vi.mock("@/lib/coach/v5/generateSessionArtifacts", () => ({ generateSessionArtifacts: vi.fn() }));
vi.mock("@/lib/coach/remote/trimRead", () => ({ activeTrimsBySession: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(), getSessionTranscript: vi.fn() }));
const db = vi.hoisted(() => ({
  inserts: [] as Array<{ table: string; row: unknown }>,
  rpc: [] as string[],
  insertError: null as unknown,
  trim: null as unknown,
  // The trims on the call (recording_trims rows), and an insert that waits until the test lets it finish.
  trims: [] as unknown[],
  holdInsert: null as null | Promise<void>,
  restores: [] as unknown[],
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string) => (db.rpc.push(fn), { data: 3, error: null }),
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "in"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: table === "recording_trims" ? (db.trim ?? { id: "t-new" }) : null, error: null });
      b.then = (res: (v: unknown) => unknown) => res({ data: table === "recording_trims" ? db.trims : table === "recording_trim_restores" ? db.restores : [], error: null });
      b.insert = (row: unknown) => {
        db.inserts.push({ table, row });
        const r: Record<string, unknown> = {
          select: () => r,
          maybeSingle: async () => {
            if (db.holdInsert) await db.holdInsert;
            return { data: { id: "t-new" }, error: db.insertError };
          },
        };
        r.then = (res: (v: unknown) => unknown) => res({ error: db.insertError });
        return r;
      };
      return b;
    },
  }),
}));

import { after } from "next/server";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { recordAudit } from "@/lib/audit/recordAudit";
import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import { activeTrimsBySession } from "@/lib/coach/remote/trimRead";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { GET, POST } from "../route";

const MGR = { userId: "m1", companyId: "co1" };
const SESSION = { id: "s1", companyId: "co1", agentId: "rep1", audioDurationSeconds: 600, startedAt: "2026-11-20T10:00:00Z", endedAt: null };
const post = (body: unknown) => [new Request("http://x", { method: "POST", body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id: "s1" }) }] as const;
const timed = [{ spokenAt: "2026-11-20T10:00:05Z" }, { spokenAt: "2026-11-20T10:01:00Z" }];

beforeEach(() => {
  vi.clearAllMocks();
  db.inserts = [];
  db.rpc = [];
  db.insertError = null;
  db.trim = null;
  db.trims = [];
  db.holdInsert = null;
  db.restores = [];
  claims.keys = [];
  claims.live.clear();
  vi.mocked(requireSalesCoachManager).mockResolvedValue(MGR);
  vi.mocked(getSession).mockResolvedValue(SESSION as never);
  vi.mocked(getSessionTranscript).mockResolvedValue(timed as never);
  vi.mocked(treeAllowsRepChecked).mockResolvedValue(true);
});

describe("POST /api/coach/remote/:id/trim", () => {
  it("a rep is refused", async () => {
    vi.mocked(requireSalesCoachManager).mockResolvedValue(null);
    expect((await POST(...post({ startMs: 0, endMs: 5000 }))).status).toBe(403);
    expect(db.inserts).toEqual([]);
  });
  it("a manager can't trim their own call", async () => {
    vi.mocked(getSession).mockResolvedValue({ ...SESSION, agentId: "m1" } as never);
    expect((await POST(...post({ startMs: 0, endMs: 5000 }))).status).toBe(403);
    expect(db.inserts).toEqual([]);
  });
  it("a rep outside the manager's tree is not found", async () => {
    vi.mocked(treeAllowsRepChecked).mockResolvedValue(false);
    expect((await POST(...post({ startMs: 0, endMs: 5000 }))).status).toBe(404);
    vi.mocked(treeAllowsRepChecked).mockResolvedValue(null); // a failed check: 503, not "not found" (review 2026-12-14)
    expect((await POST(...post({ startMs: 0, endMs: 5000 }))).status).toBe(503);
    expect(db.inserts).toEqual([]);
  });
  it("refuses when a transcript line has no time (the words could not be found, so 'trimmed' would be untrue)", async () => {
    vi.mocked(getSessionTranscript).mockResolvedValue([...timed, { spokenAt: null }] as never);
    expect((await POST(...post({ startMs: 0, endMs: 5000 }))).status).toBe(409);
    expect(db.inserts).toEqual([]);
  });
  it("trims: one row, an audit row, a version copy, and the AI reads redone after the response", async () => {
    const res = await POST(...post({ startMs: 55_000, endMs: 70_000 }));
    expect(res.status).toBe(200);
    expect(db.inserts).toEqual([{ table: "recording_trims", row: { company_id: "co1", session_id: "s1", start_ms: 55_000, end_ms: 70_000, trimmed_by: "m1" } }]);
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "recording.trim", objectId: "s1" }));
    expect(db.rpc).toEqual(["copy_transcript_version"]);
    expect(after).toHaveBeenCalledOnce();
    expect(await res.json()).toMatchObject({ ok: true, reprocessing: true });
  });
  it("restoring twice is a 409, with no audit row for the second", async () => {
    db.trim = { id: "00000000-0000-4000-8000-000000000001", start_ms: 1000, end_ms: 5000 };
    db.insertError = null;
    expect((await POST(...post({ restoreTrimId: "00000000-0000-4000-8000-000000000001" }))).status).toBe(200);
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "recording.trim_restore" }));
    vi.mocked(recordAudit).mockClear();
    db.insertError = { code: "23505", message: "dup" };
    // the trim lookup succeeds; only the restore insert collides (recording_trim_restores_once)
    const res = await POST(...post({ restoreTrimId: "00000000-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(409);
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("a second press of the same trim while the first is still going is a 409 building: one trim, one regeneration (sweep 2026-12-26)", async () => {
    let let_go: () => void = () => {};
    db.holdInsert = new Promise<void>((res) => (let_go = res));
    const first = POST(...post({ startMs: 55_000, endMs: 70_000 }));
    await vi.waitFor(() => expect(db.inserts).toHaveLength(1));
    const second = await POST(...post({ startMs: 55_000, endMs: 70_000 }));
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    let_go();
    expect((await first).status).toBe(200);
    expect(db.inserts).toHaveLength(1);
    expect(db.rpc).toEqual(["copy_transcript_version"]);
    expect(after).toHaveBeenCalledOnce();
    expect(claims.keys).toEqual(["trim:s1:55000:70000", "trim:s1:55000:70000"]);
  });
  it("a section already trimmed and still in force is answered as done: nothing added, no new version, nothing paid (sweep 2026-12-26)", async () => {
    db.trims = [{ id: "t1", start_ms: 55_000, end_ms: 70_000, created_at: "c", trimmed_by: "m1" }];
    const res = await POST(...post({ startMs: 55_000, endMs: 70_000 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, already: true, reprocessing: false, trims: [{ id: "t1", startMs: 55_000, endMs: 70_000 }] });
    expect(db.inserts).toEqual([]);
    expect(db.rpc).toEqual([]);
    expect(after).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("a trim of the same section that was restored does not count: the section is trimmed again (sweep 2026-12-26)", async () => {
    db.trims = [{ id: "t1", start_ms: 55_000, end_ms: 70_000, created_at: "c", trimmed_by: "m1" }];
    db.restores = [{ trim_id: "t1" }];
    const res = await POST(...post({ startMs: 55_000, endMs: 70_000 }));
    expect(res.status).toBe(200);
    expect(db.inserts).toHaveLength(1);
    expect(db.rpc).toEqual(["copy_transcript_version"]);
  });
  it("a malformed restore id is a 400, never a database error (review #7)", async () => {
    expect((await POST(...post({ restoreTrimId: "not-a-uuid" }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
});

describe("GET /api/coach/remote/:id/trim — one reader for the active set (§2.2)", () => {
  const get = () => [new Request("http://x") as never, { params: Promise.resolve({ id: "s1" }) }] as const;
  beforeEach(() => vi.mocked(resolveApiAuth).mockResolvedValue({ userId: "u1" } as never));
  it("a call the caller can't open is not found, and no trims are read", async () => {
    vi.mocked(getSession).mockResolvedValue(null as never);
    expect((await GET(...get())).status).toBe(404);
    expect(activeTrimsBySession).not.toHaveBeenCalled();
  });
  it("reads through the same reader the stats route picks the silenced copy with, pinned to the call's company", async () => {
    vi.mocked(activeTrimsBySession).mockResolvedValue(new Map([["s1", [{ id: "t1", start_ms: 1000, end_ms: 2000, created_at: "c", trimmed_by: "m1" }]]]) as never);
    const res = await GET(...get());
    expect(await res.json()).toEqual({ trims: [{ id: "t1", startMs: 1000, endMs: 2000, at: "c" }] });
    expect(vi.mocked(activeTrimsBySession).mock.calls[0]?.slice(1)).toEqual(["co1", ["s1"]]);
  });
  it("a failed read is a 500, never an empty list (an empty list would play nothing skipped)", async () => {
    vi.mocked(activeTrimsBySession).mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(...get())).status).toBe(500);
  });
});
