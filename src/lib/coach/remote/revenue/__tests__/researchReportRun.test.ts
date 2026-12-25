import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Writing and reading research reports (C-AI-31 / C-AI-11). Pinned: a stored report for the same basis is returned with
 * no claim and no paid run; otherwise the run is claimed first (once_claims "ai_run") and a claim another request holds
 * means no paid run ("writing", or the report if it landed meanwhile); a stale claim is cleared and taken; a run that
 * saved nothing gives the claim back, a saved one keeps it. Reading shows only a report whose calls and deals the reader
 * may still open, the current basis first.
 */
const st = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  readErr: null as null | { code?: string; message: string },
  insertErr: null as null | { code?: string; message: string },
  inserts: [] as Array<Record<string, unknown>>,
  claim: [] as Array<"won" | "taken" | "unavailable" | "throw">,
  claims: 0,
  releases: 0,
  stale: false,
  ai: { text: "" } as { text: string; suppressed?: boolean },
  aiCalls: 0,
  aiThrows: false,
  shut: new Set<string>(),
  seenDeals: null as string[] | null,
  dealsErr: null as null | { message: string },
  claimRow: null as null | { created_at: string },
  claimErr: null as null | { code?: string; message: string },
  // Review round 44: the stored-report read numbered this (1-based) fails; and a row another request stored meanwhile.
  reads: 0,
  readFailAt: null as number | null,
  concurrent: null as null | Record<string, unknown>,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
vi.mock("@/lib/claude", () => ({
  researchReportCoach: vi.fn(async () => {
    st.aiCalls++;
    if (st.aiThrows) throw new Error("boom");
    return st.ai;
  }),
}));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: vi.fn(async () => {
    st.claims++;
    const c = st.claim.shift() ?? "won";
    if (c === "throw") throw new Error("once claim failed: x");
    return c;
  }),
  releaseOnce: vi.fn(async () => { st.releases++; }),
  releaseStaleOnce: vi.fn(async () => st.stale),
}));
vi.mock("@/lib/coach/remote/revenue/briefAccess", () => ({
  briefVerdicts: vi.fn(async (_d: unknown, _a: unknown, _u: unknown, bases: string[][]) => bases.map((b) => b.every((id) => !st.shut.has(id)))),
}));

function q(table: string) {
  const f: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit"]) b[m] = () => b;
  b.eq = (c: string, v: unknown) => ((f[c] = v), b);
  b.in = (c: string, v: unknown) => ((f[c] = v), b);
  const matching = () => st.rows.filter((r) => Object.entries(f).every(([k, v]) => k === "company_id" || k === "scope" || k === "key" || r[k] === v)).sort((a, z) => Number(z.id) - Number(a.id));
  b.maybeSingle = async () => {
    if (table === "once_claims") return { data: st.claimRow, error: st.claimErr };
    st.reads++;
    if (st.readFailAt !== null && st.reads === st.readFailAt) return { data: null, error: { message: "down" } };
    return st.readErr ? { data: null, error: st.readErr } : { data: matching()[0] ?? null, error: null };
  };
  b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
    if (table === "remote_prospects_current") {
      const ids = (f.id as string[]) ?? [];
      return Promise.resolve(st.dealsErr ? { data: null, error: st.dealsErr } : { data: ids.filter((i) => (st.seenDeals ?? ids).includes(i)).map((id) => ({ id })), error: null }).then(res, rej);
    }
    return Promise.resolve(st.readErr ? { data: null, error: st.readErr } : { data: matching(), error: null }).then(res, rej);
  };
  b.insert = async (row: Record<string, unknown>) => {
    st.inserts.push(row);
    if (st.concurrent) st.rows.push(st.concurrent);
    if (st.insertErr) return { error: st.insertErr };
    st.rows.push({ id: st.rows.length + 100, created_at: "2026-12-25T10:00:00Z", ...row });
    return { error: null };
  };
  return b;
}
const db = { from: q } as never;

import { readResearchReport, researchWriting, writeResearchReport, type Gathered } from "../researchReportRun";
import { researchBasis } from "../researchReport";

const gathered: Gathered = {
  calls: [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", version: 1, lines: [{ seq: 4, speaker: "customer", text: "March.", atMs: 1000 }] }],
  linked: 1,
  recordText: "Now: stage Proposal (open).\n\nContacts:\n- Pat Lee, CFO",
  prospectIds: ["d1"],
  contactIds: ["k1"],
  basis: "",
};
const BASIS = researchBasis(gathered.calls, gathered.recordText);
gathered.basis = BASIS;
const good = JSON.stringify({ summary: [], buyer: [{ text: "Needs it by March.", cites: [{ call: "C1", seq: 4 }] }], risks: [], questions: [], next: [{ text: "Call Pat.", cites: [{ record: "R2" }] }] });
const report = { summary: [], buyer: [{ text: "x", cites: [] }], risks: [], questions: [], next: [], read: { calls: 1, recordLines: 2 } };
const write = () => writeResearchReport(db, { subject: "deal", id: "d1", companyId: "co1", actorId: "u1", aiCompanyId: "co1", gathered });

beforeEach(() => {
  Object.assign(st, { rows: [], readErr: null, insertErr: null, inserts: [], claim: [], claims: 0, releases: 0, stale: false, ai: { text: good }, aiCalls: 0, aiThrows: false, shut: new Set(), seenDeals: null, dealsErr: null, claimRow: null, claimErr: null, reads: 0, readFailAt: null, concurrent: null });
});

describe("writeResearchReport", () => {
  it("returns the stored report for the same basis with no claim and no paid run", async () => {
    st.rows = [{ id: 1, subject: "deal", prospect_id: "d1", basis: BASIS, report, created_at: "t0" }];
    const r = await write();
    expect(r).toMatchObject({ id: 1, stored: true });
    expect(st.claims).toBe(0);
    expect(st.aiCalls).toBe(0);
  });

  it("claims first, runs once, stores what it read, and keeps the claim", async () => {
    const r = await write();
    expect(st.claims).toBe(1);
    expect(st.aiCalls).toBe(1);
    expect(r).toMatchObject({ stored: false });
    expect(st.inserts[0]).toMatchObject({ subject: "deal", prospect_id: "d1", basis: BASIS, session_ids: ["s1"], prospect_ids: ["d1"], contact_ids: ["k1"], created_by: "u1", company_id: "co1" });
    expect(st.inserts[0]).not.toHaveProperty("account_id");
    expect(st.releases).toBe(0);
  });

  it("a claim another request holds means no paid run: 'writing'", async () => {
    st.claim = ["taken"];
    expect(await write()).toBe("writing");
    expect(st.aiCalls).toBe(0);
    expect(st.releases).toBe(0);
  });

  it("a held claim whose report landed meanwhile returns that report, still with no paid run", async () => {
    st.claim = ["taken"];
    let reads = 0;
    const orig = st.rows;
    // The first read finds nothing; the read after the refused claim finds the other request's report.
    Object.defineProperty(st, "rows", {
      configurable: true,
      get: () => (reads++ === 0 ? orig : [{ id: 7, subject: "deal", prospect_id: "d1", basis: BASIS, report, created_at: "t1" }]),
      set: () => {},
    });
    const r = await write();
    Object.defineProperty(st, "rows", { configurable: true, writable: true, value: [] });
    expect(r).toMatchObject({ id: 7, stored: true });
    expect(st.aiCalls).toBe(0);
  });

  // Review round 44, survivor R15: a claim another request holds, and the read after it fails: "failed", not "writing".
  it("a held claim whose re-read fails is 'failed' (couldn't check), never 'writing', and no paid run", async () => {
    st.claim = ["taken"];
    st.readFailAt = 2;
    expect(await write()).toBe("failed");
    expect(st.reads).toBe(2);
    expect(st.aiCalls).toBe(0);
    expect(st.releases).toBe(0);
  });

  // Review round 44, survivor R10: the insert hits the unique index (another request stored this basis first); the
  // saved report is read back and returned as saved, and the claim is kept.
  it("an insert refused by the unique index reads the saved report back and returns it", async () => {
    st.insertErr = { code: "23505", message: "duplicate key value violates unique constraint" };
    st.concurrent = { id: 9, subject: "deal", prospect_id: "d1", basis: BASIS, report, created_at: "2026-12-25T10:00:05Z" };
    const r = await write();
    expect(r).toMatchObject({ id: 9, createdAt: "2026-12-25T10:00:05Z", basis: BASIS, stored: false });
    expect(st.aiCalls).toBe(1);
    expect(st.releases).toBe(0);
  });

  it("an insert refused by the unique index whose read-back finds nothing is 'failed' and gives the claim back", async () => {
    st.insertErr = { code: "23505", message: "duplicate key value violates unique constraint" };
    expect(await write()).toBe("failed");
    expect(st.releases).toBe(1);
  });

  it("a stale claim (a run that died) is cleared and taken", async () => {
    st.claim = ["taken", "won"];
    st.stale = true;
    expect(await write()).toMatchObject({ stored: false });
    expect(st.claims).toBe(2);
    expect(st.aiCalls).toBe(1);
  });

  it("a claim that can't be made refuses before any paid run", async () => {
    st.claim = ["throw"];
    expect(await write()).toBe("failed");
    expect(st.aiCalls).toBe(0);
  });

  it.each([
    ["suppressed", () => { st.ai = { text: "", suppressed: true }; }],
    ["unusable", () => { st.ai = { text: "not json" }; }],
    ["failed", () => { st.insertErr = { code: "XX000", message: "down" }; }],
    ["failed", () => { st.aiThrows = true; }],
  ])("a run that saved nothing (%s) gives the claim back", async (want, arrange) => {
    arrange();
    expect(await write()).toBe(want);
    expect(st.releases).toBe(1);
  });

  it("a failed first read refuses with no claim", async () => {
    st.readErr = { message: "down" };
    expect(await write()).toBe("failed");
    expect(st.claims).toBe(0);
  });
});

describe("readResearchReport", () => {
  const read = () => readResearchReport(db, db, { subject: "deal", id: "d1", viewerId: "u1", basis: BASIS });
  it("the current basis first", async () => {
    st.rows = [
      { id: 2, subject: "deal", prospect_id: "d1", basis: "old", report, created_at: "t2", session_ids: ["s0"], prospect_ids: ["d1"] },
      { id: 1, subject: "deal", prospect_id: "d1", basis: BASIS, report, created_at: "t1", session_ids: ["s1"], prospect_ids: ["d1"] },
    ];
    expect(await read()).toMatchObject({ id: 1, basis: BASIS });
  });
  it("a report quoting a call the reader can't open is not theirs: an older one they can open is shown", async () => {
    st.rows = [
      { id: 3, subject: "deal", prospect_id: "d1", basis: "b3", report, created_at: "t3", session_ids: ["hid"], prospect_ids: ["d1"] },
      { id: 2, subject: "deal", prospect_id: "d1", basis: "b2", report, created_at: "t2", session_ids: ["s1"], prospect_ids: ["d1"] },
    ];
    st.shut = new Set(["hid"]);
    expect(await read()).toMatchObject({ id: 2 });
    st.shut = new Set(["hid", "s1"]);
    expect(await read()).toBeNull();
  });
  it("a report that read a deal the reader can't open is not theirs", async () => {
    st.rows = [{ id: 4, subject: "deal", prospect_id: "d1", basis: "b4", report, created_at: "t4", session_ids: [], prospect_ids: ["d1", "d9"] }];
    st.seenDeals = ["d1"];
    expect(await read()).toBeNull();
    st.seenDeals = ["d1", "d9"];
    expect(await read()).toMatchObject({ id: 4 });
  });
  it("no table is 'missing'; any other failed read is 'failed', never 'no report'", async () => {
    st.readErr = { code: "42P01", message: "no table" };
    expect(await read()).toBe("missing");
    st.readErr = { code: "XX000", message: "down" };
    expect(await read()).toBe("failed");
    st.readErr = null;
    st.rows = [{ id: 5, subject: "deal", prospect_id: "d1", basis: "b5", report, created_at: "t5", session_ids: [], prospect_ids: ["d1"] }];
    st.dealsErr = { message: "down" };
    expect(await read()).toBe("failed");
  });
});

describe("researchWriting", () => {
  const w = () => researchWriting(db, { subject: "deal", id: "d1", companyId: "co1", basis: BASIS });
  it("a fresh claim is being written; an old one, none, or no table is not; a failed read can't tell", async () => {
    st.claimRow = { created_at: new Date().toISOString() };
    expect(await w()).toBe(true);
    st.claimRow = { created_at: new Date(Date.now() - 10 * 60_000).toISOString() };
    expect(await w()).toBe(false);
    st.claimRow = null;
    expect(await w()).toBe(false);
    st.claimErr = { code: "PGRST205", message: "no table" };
    expect(await w()).toBe(false);
    st.claimErr = { code: "XX000", message: "down" };
    expect(await w()).toBeNull();
  });
});
