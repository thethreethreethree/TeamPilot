import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The account's research report route (C-AI-31 / C-AI-11). Pinned: signed-out, a bad id and a account the caller can't
 * open are refused before anything is read; a failed read says so and is never "no report"; GET reads with the caller's
 * own client and says whether a report is stale or being written; POST refuses with no calls or no transcripts, says
 * "being written" (no second paid run) when the run is claimed elsewhere, and says each failure in one plain sentence.
 */
const st = vi.hoisted(() => ({
  auth: { userId: "u1", companyId: "co1" } as unknown,
  row: { id: "x", company_id: "co1" } as unknown,
  rowErr: null as null | { message: string },
  gathered: { calls: [{ sessionId: "s1", startedAt: "t", version: 1, lines: [] }], linked: 1, recordText: "Now: x", prospectIds: [], contactIds: [] } as unknown,
  found: null as unknown,
  writing: false as boolean | null,
  write: "writing" as unknown,
  readArgs: [] as unknown[],
  writeArgs: [] as unknown[],
  tables: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
const callerDb = {
  from: (t: string) => {
    st.tables.push(t);
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = () => b;
    b.maybeSingle = async () => ({ data: st.row, error: st.rowErr });
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));
vi.mock("@/lib/coach/remote/revenue/researchReportRun", () => ({
  gatherDeal: vi.fn(async () => st.gathered),
  gatherAccount: vi.fn(async () => st.gathered),
  readResearchReport: vi.fn(async (_d: unknown, _a: unknown, args: unknown) => (st.readArgs.push(args), st.found)),
  researchWriting: vi.fn(async () => st.writing),
  writeResearchReport: vi.fn(async (_a: unknown, args: unknown) => (st.writeArgs.push(args), st.write)),
}));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { gatherAccount } from "@/lib/coach/remote/revenue/researchReportRun";
import { researchBasis } from "@/lib/coach/remote/revenue/researchReport";
const ID = "11111111-1111-4111-8111-111111111111";
const P = (v = ID) => ({ params: Promise.resolve({ aid: v }) });
const get = async (v?: string) => { const r = await GET(new NextRequest("http://x/api"), P(v)); return { status: r.status, j: await r.json() }; };
const post = async (v?: string) => { const r = await POST(new NextRequest("http://x/api", { method: "POST" }), P(v)); return { status: r.status, j: await r.json() }; };
const report = { summary: [], buyer: [], risks: [], questions: [], next: [], read: { calls: 1, recordLines: 1 } };
const BASIS = researchBasis([{ sessionId: "s1", version: 1 }], "Now: x");

beforeEach(() => {
  st.auth = { userId: "u1", companyId: "co1" };
  st.row = { id: ID, company_id: "co1" };
  st.rowErr = null;
  st.gathered = { calls: [{ sessionId: "s1", startedAt: "t", version: 1, lines: [] }], linked: 1, recordText: "Now: x", prospectIds: [], contactIds: [], basis: BASIS };
  st.found = null;
  st.writing = false;
  st.write = "writing";
  st.readArgs = [];
  st.writeArgs = [];
  st.tables = [];
  vi.mocked(gatherAccount).mockClear();
});

describe("GET /api/coach/remote/.../research (account)", () => {
  it("refuses signed-out, a bad id, and a account the caller can't open, before gathering anything", async () => {
    st.auth = null;
    expect((await get()).status).toBe(401);
    st.auth = { userId: "u1", companyId: "co1" };
    expect((await get("nope")).status).toBe(404);
    st.row = null;
    expect(await get()).toEqual({ status: 404, j: { error: "Account not found." } });
    expect(gatherAccount).not.toHaveBeenCalled();
    expect(st.tables).toEqual(["accounts"]);
  });
  it("a failed read of the account, its calls and record, or the report says so", async () => {
    st.rowErr = { message: "down" };
    expect(await get()).toEqual({ status: 500, j: { error: "Couldn't read this account." } });
    st.rowErr = null;
    st.gathered = "failed";
    expect(await get()).toEqual({ status: 500, j: { error: "Couldn't read this account's calls and record." } });
    st.gathered = "hidden";
    expect((await get()).status).toBe(404);
    st.gathered = { calls: [], linked: 0, recordText: "Now: x", prospectIds: [], contactIds: [] };
    st.found = "failed";
    expect(await get()).toEqual({ status: 500, j: { error: "Couldn't read this account's research report." } });
    st.found = "missing";
    expect(await get()).toEqual({ status: 200, j: { available: false } });
  });
  it("a current report is not stale and not being written; the reader's own id decides what they see", async () => {
    st.found = { id: 1, report, createdAt: "t1", basis: BASIS };
    st.writing = true; // never asked for a current report
    expect((await get()).j).toEqual({ available: true, report, createdAt: "t1", stale: false, writing: false, calls: 1, linked: 1 });
    expect(st.readArgs[0]).toEqual({ subject: "account", id: ID, viewerId: "u1", basis: BASIS });
  });
  // Review round 44: the staleness check uses the basis the gather worked out (the one the write stores), not its own.
  it("judges staleness by the basis the gather carries (CLAUDE.md §2.2)", async () => {
    st.gathered = { ...(st.gathered as object), basis: "basis-from-gather" };
    st.found = { id: 1, report, createdAt: "t1", basis: "basis-from-gather" };
    expect((await get()).j).toMatchObject({ stale: false, writing: false });
    expect((st.readArgs.at(-1) as { basis: string }).basis).toBe("basis-from-gather");
    st.found = { id: 1, report, createdAt: "t1", basis: BASIS };
    expect((await get()).j).toMatchObject({ stale: true });
  });
  it("an older report is stale, and says whether a fresh one is being written; none at all says so too", async () => {
    st.found = { id: 1, report, createdAt: "t1", basis: "old" };
    st.writing = true;
    expect((await get()).j).toMatchObject({ report, stale: true, writing: true });
    st.found = null;
    st.writing = null;
    expect((await get()).j).toEqual({ available: true, report: null, createdAt: null, stale: false, writing: null, calls: 1, linked: 1 });
  });
});

describe("POST /api/coach/remote/.../research (account)", () => {
  it("refuses with no linked calls or no transcripts, before any run", async () => {
    st.gathered = { calls: [], linked: 0, recordText: "", prospectIds: [], contactIds: [] };
    expect(await post()).toEqual({ status: 409, j: { error: "Link calls to this account first. The report reads its calls and its record." } });
    st.gathered = { calls: [], linked: 2, recordText: "", prospectIds: [], contactIds: [] };
    expect(await post()).toEqual({ status: 409, j: { error: "This account's calls have no transcripts yet." } });
    expect(st.writeArgs).toEqual([]);
  });
  it("a failed gather writes nothing", async () => {
    st.gathered = "failed";
    expect((await post()).status).toBe(500);
    expect(st.writeArgs).toEqual([]);
  });
  it("writes under the account's company, as the caller, billed to the caller's company", async () => {
    st.row = { id: ID, company_id: "co9" };
    st.write = { id: 3, report, createdAt: "t3", basis: BASIS, stored: false };
    expect(await post()).toEqual({ status: 200, j: { report, createdAt: "t3", stale: false, stored: false } });
    expect(st.writeArgs[0]).toMatchObject({ subject: "account", id: ID, companyId: "co9", actorId: "u1", aiCompanyId: "co1" });
  });
  it.each([
    ["writing", 409, { error: "This report is already being written. It will show here when it's done.", writing: true }],
    ["suppressed", 409, { error: "The coach isn't answering on this account right now." }],
    ["unusable", 502, { error: "The report didn't come back usable, so nothing was saved. Try again." }],
    ["failed", 500, { error: "The report couldn't be written or saved. Try again." }],
  ])("%s says so in one plain sentence", async (w, status, j) => {
    st.write = w;
    expect(await post()).toEqual({ status, j });
  });
});
