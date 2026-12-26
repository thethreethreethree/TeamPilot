import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * R25a: Ask about a deal gives the coach the deal's record, read as the caller, before any AI call. A record the caller
 * can't see is left out and said (recordIncluded: false); a failed read stops with no AI call; no prospectId = calls only.
 */
const st = vi.hoisted(() => ({ rec: { text: "Now: stage Proposal" } as unknown, ask: vi.fn(), deep: vi.fn(), only: vi.fn(), load: vi.fn(), keys: [] as string[], held: new Set<string>(), saved: true as boolean | undefined }));
// Gong builder 4: the run claim, as aiRunClaim answers it — a key another press holds is a 409 with nothing paid for.
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      st.keys.push(a.key);
      if (st.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      return run("won");
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ caller: true })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/remote/revenue/dealRecord", () => ({
  loadDealRecord: (...a: unknown[]) => (st.load("deal", ...a), Promise.resolve(st.rec)),
  loadAccountRecord: (...a: unknown[]) => (st.load("account", ...a), Promise.resolve(st.rec)),
  loadContactRecord: (...a: unknown[]) => (st.load("contact", ...a), Promise.resolve(st.rec)),
}));
vi.mock("@/lib/coach/remote/askCoach", () => ({
  ASK_NOTES_MAX: 8000,
  DEEP_BATCH: 10,
  DEEP_MAX: 50,
  listChats: vi.fn(),
  listRecentChats: (...a: unknown[]) => (st.load("recent", ...a), Promise.resolve({ available: true, chats: [] })),
  askCoach: (a: unknown) => (st.ask(a), Promise.resolve({ ok: true, answer: "A.", chatId: st.saved ? "ch1" : null, citations: [], suppressed: false, saved: st.saved })),
  askRecordOnly: (a: unknown) => (st.only(a), Promise.resolve({ ok: true, answer: "R.", chatId: null, citations: [], suppressed: false })),
  askCoachDeep: (a: unknown) => (st.deep(a), Promise.resolve({ ok: true, answer: "D.", chatId: null, citations: [], suppressed: false, batches: 2, skipped: 0 })),
}));
import { POST } from "../route";
const PID = "11111111-1111-4111-8111-111111111111";
const post = (body: unknown) => POST(new NextRequest("http://x/api/coach/remote/ask", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.rec = { text: "Now: stage Proposal" };
  st.ask.mockClear();
  st.deep.mockClear();
  st.only.mockClear();
  st.load.mockClear();
  st.keys = [];
  st.held.clear();
  st.saved = true;
});

describe("ask route with a deal's record (R25a)", () => {
  it("allowed: the record is read as the caller and given to the coach, normal and deep", async () => {
    const j = await (await post({ question: "What's blocking?", sessionIds: ["s1"], prospectId: PID })).json();
    expect(j.recordIncluded).toBe(true);
    expect(st.load).toHaveBeenCalledWith("deal", { caller: true }, PID);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ record: "Now: stage Proposal", recordLabel: "DEAL RECORD", db: { caller: true } });
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    const d = await (await post({ question: "What's blocking?", sessionIds: ids, deep: true, prospectId: PID })).json();
    expect(d.recordIncluded).toBe(true);
    expect(st.deep.mock.calls[0]![0]).toMatchObject({ record: "Now: stage Proposal" });
  });
  // Review fix: a request refused for its call count reads no record.
  it("refused: a wrong call count is refused before the record is read, normal and deep", async () => {
    // No calls with a record is the record-only Ask (C-AI-36, 2026-12-26), so the refused count here is too many.
    expect((await post({ question: "What's blocking?", sessionIds: Array.from({ length: 11 }, (_, i) => `s${i}`), prospectId: PID })).status).toBe(400);
    expect((await post({ question: "What's blocking?", sessionIds: Array.from({ length: 60 }, (_, i) => `s${i}`), deep: true, prospectId: PID })).status).toBe(400);
    expect(st.load).not.toHaveBeenCalled();
  });
  it("a deal the caller can't see: answered from the calls, and said", async () => {
    st.rec = "hidden";
    const j = await (await post({ question: "What's blocking?", sessionIds: ["s1"], prospectId: PID })).json();
    expect(j.recordIncluded).toBe(false);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ record: undefined });
  });
  it("refused: a failed record read stops before any AI call; a bad deal id is 400", async () => {
    st.rec = "failed";
    const r = await post({ question: "What's blocking?", sessionIds: ["s1"], prospectId: PID });
    expect(r.status).toBe(500);
    expect(st.ask).not.toHaveBeenCalled();
    expect((await post({ question: "What's blocking?", sessionIds: ["s1"], prospectId: "nope" })).status).toBe(400);
    expect(st.load).toHaveBeenCalledTimes(1);
  });
  it("no deal: calls only — nothing read, no record, no recordIncluded", async () => {
    const j = await (await post({ question: "What's blocking?", sessionIds: ["s1"] })).json();
    expect(st.load).not.toHaveBeenCalled();
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ record: undefined });
    expect(j.recordIncluded).toBeUndefined();
  });
  it("R25b: an account's record is read as the caller and labelled ACCOUNT RECORD; a failed read stops; both at once is refused", async () => {
    const j = await (await post({ question: "What do they care about?", sessionIds: ["s1"], accountId: PID })).json();
    expect(j.recordIncluded).toBe(true);
    expect(st.load).toHaveBeenCalledWith("account", { caller: true }, PID);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ record: "Now: stage Proposal", recordLabel: "ACCOUNT RECORD" });
    st.rec = "failed";
    expect((await post({ question: "What do they care about?", sessionIds: ["s1"], accountId: PID })).status).toBe(500);
    expect(st.ask).toHaveBeenCalledTimes(1);
    expect((await post({ question: "What do they care about?", sessionIds: ["s1"], accountId: PID, prospectId: PID })).status).toBe(400);
    expect((await post({ question: "What do they care about?", sessionIds: ["s1"], accountId: "x" })).status).toBe(400);
  });
  it("C-AI-32: recent chats take a 2 to 100 character search; outside that is a 400 with no read", async () => {
    const { GET } = await import("../route");
    const get = (qs: string) => GET(new NextRequest(`http://x/api/coach/remote/ask?${qs}`));
    expect((await get("recent=1&q=budget")).status).toBe(200);
    expect(st.load).toHaveBeenLastCalledWith("recent", { caller: true }, "co1", "u1", "budget");
    expect((await get("recent=1")).status).toBe(200);
    expect(st.load).toHaveBeenLastCalledWith("recent", { caller: true }, "co1", "u1", undefined);
    st.load.mockClear();
    expect((await get("recent=1&q=a")).status).toBe(400);
    expect((await get(`recent=1&q=${"x".repeat(101)}`)).status).toBe(400);
    expect(st.load).not.toHaveBeenCalled();
  });
});

describe("ask route with the asker's notes (C-AI-29)", () => {
  it("allowed: trimmed notes reach the coach, normal and deep; no notes sends none", async () => {
    expect((await post({ question: "Budget?", sessionIds: ["s1"], notes: "  Their CFO emailed: budget is 40k.  " })).status).toBe(200);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ notes: "Their CFO emailed: budget is 40k." });
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    expect((await post({ question: "Budget?", sessionIds: ids, deep: true, notes: "Budget 40k." })).status).toBe(200);
    expect(st.deep.mock.calls[0]![0]).toMatchObject({ notes: "Budget 40k." });
    await post({ question: "Budget?", sessionIds: ["s1"] });
    expect(st.ask.mock.calls[1]![0]).toMatchObject({ notes: undefined });
  });
  it("refused: blank, too long or not text is 400 before any AI call", async () => {
    for (const notes of ["   ", "x".repeat(8001), 42, ["a"]]) expect((await post({ question: "Budget?", sessionIds: ["s1"], notes })).status).toBe(400);
    expect((await post({ question: "Budget?", sessionIds: ["s1"], notes: "x".repeat(8000) })).status).toBe(200);
    expect(st.ask).toHaveBeenCalledTimes(1);
  });
});

describe("ask route with a contact's record (C-AI-36, Gong builder 4)", () => {
  it("allowed: the contact's record is read as the caller and labelled CONTACT RECORD", async () => {
    const j = await (await post({ question: "What does she care about?", sessionIds: ["s1"], contactId: PID })).json();
    expect(j.recordIncluded).toBe(true);
    expect(st.load).toHaveBeenCalledWith("contact", { caller: true }, PID);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ record: "Now: stage Proposal", recordLabel: "CONTACT RECORD", db: { caller: true } });
  });
  it("a contact the caller can't see: answered from the calls, and said", async () => {
    st.rec = "hidden";
    const j = await (await post({ question: "What does she care about?", sessionIds: ["s1"], contactId: PID })).json();
    expect(j.recordIncluded).toBe(false);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ record: undefined, recordLabel: "CONTACT RECORD" });
  });
  it("refused: a failed read, a bad id or a contact with a deal is refused before any AI call", async () => {
    st.rec = "failed";
    expect((await post({ question: "What does she care about?", sessionIds: ["s1"], contactId: PID })).status).toBe(500);
    expect((await post({ question: "What does she care about?", sessionIds: ["s1"], contactId: "nope" })).status).toBe(400);
    const both = await post({ question: "What does she care about?", sessionIds: ["s1"], contactId: PID, prospectId: PID });
    expect(both.status).toBe(400);
    expect((await both.json()).error).toBe("Ask about one deal, account or contact at a time.");
    expect(st.ask).not.toHaveBeenCalled();
  });
});

describe("ask route run claim (Gong builder 4)", () => {
  it("allowed: each Ask holds a key of ids and a hash only; another question is another key", async () => {
    await post({ question: "What does she care about?", sessionIds: ["s2", "s1"], contactId: PID });
    await post({ question: "What does she care about?", sessionIds: ["s1", "s2"], contactId: PID });
    await post({ question: "Who decides?", sessionIds: ["s1", "s2"], contactId: PID });
    expect(st.keys[0]).toMatch(/^ask:u1:[0-9a-f]{64}$/);
    expect(st.keys[0]).not.toContain("care");
    expect(st.keys[1]).toBe(st.keys[0]);
    expect(st.keys[2]).not.toBe(st.keys[0]);
    expect(st.ask).toHaveBeenCalledTimes(3);
  });
  it("refused: the same question pressed again while it is answered is a 409 and pays for nothing, normal and deep", async () => {
    await post({ question: "Who decides?", sessionIds: ["s1"], contactId: PID });
    st.held.add(st.keys[0]!);
    st.ask.mockClear();
    const r = await post({ question: "Who decides?", sessionIds: ["s1"], contactId: PID });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ building: true });
    expect(st.ask).not.toHaveBeenCalled();
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    await post({ question: "Who decides?", sessionIds: ids, deep: true });
    st.held.add(st.keys[st.keys.length - 1]!);
    st.deep.mockClear();
    expect((await post({ question: "Who decides?", sessionIds: ids, deep: true })).status).toBe(409);
    expect(st.deep).not.toHaveBeenCalled();
  });
});

describe("ask route about a record alone, no calls (C-AI-36, 2026-12-26)", () => {
  it("allowed: a contact with no calls is answered from their record, read as the caller, not saved and citing nothing", async () => {
    st.rec = { text: "Contact: Ana; title CFO", empty: false };
    const r = await post({ question: "Where do her deals stand?", contactId: PID, notes: "Met at the fair." });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ answer: "R.", chatId: null, citations: [], recordIncluded: true, recordOnly: true, saved: false });
    expect(st.load).toHaveBeenCalledWith("contact", { caller: true }, PID);
    expect(st.only.mock.calls[0]![0]).toMatchObject({ companyId: "co1", question: "Where do her deals stand?", record: "Contact: Ana; title CFO", recordLabel: "CONTACT RECORD", notes: "Met at the fair." });
    expect(st.ask).not.toHaveBeenCalled();
    expect(st.deep).not.toHaveBeenCalled();
  });
  it("allowed: a deal or an account with no calls too", async () => {
    expect((await (await post({ question: "What's next?", prospectId: PID })).json()).recordOnly).toBe(true);
    expect((await (await post({ question: "What's next?", accountId: PID })).json()).recordOnly).toBe(true);
    expect(st.only.mock.calls.map((c) => (c[0] as { recordLabel: string }).recordLabel)).toEqual(["DEAL RECORD", "ACCOUNT RECORD"]);
  });
  it("refused: a record the caller can't open is a 403, with no AI run", async () => {
    st.rec = "hidden";
    const r = await post({ question: "Where do her deals stand?", contactId: PID });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/isn't open to you, and there are no calls to read/);
    expect(st.only).not.toHaveBeenCalled();
    expect(st.keys).toEqual([]);
  });
  it("refused: a person with nothing on record is a 409 with no building flag, and no AI run", async () => {
    st.rec = { text: "Contact: Ana", empty: true };
    const r = await post({ question: "Where do her deals stand?", contactId: PID });
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.building).toBeUndefined();
    expect(j.error).toMatch(/Nothing is on record for this person yet/);
    expect(st.only).not.toHaveBeenCalled();
  });
  it("refused: an account with nothing on record is a 409 naming the account, and no AI run (review round 50)", async () => {
    st.rec = { text: "Account: Acme. 0 deals you can see.", empty: true };
    const r = await post({ question: "Where does this account stand?", accountId: PID });
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.building).toBeUndefined();
    expect(j.error).toBe("Nothing is on record for this account yet: no deal you can see and nothing logged. Add a deal to it or log a call first.");
    expect(st.only).not.toHaveBeenCalled();
  });
  it("refused: a failed record read is a 500 with no AI run; no record and no calls is still a 400", async () => {
    st.rec = "failed";
    expect((await post({ question: "Where do her deals stand?", contactId: PID })).status).toBe(500);
    expect(st.only).not.toHaveBeenCalled();
    expect((await post({ question: "Where do her deals stand?", sessionIds: [] })).status).toBe(400);
  });
  it("the same question pressed again while the first answers is a 409 building, and nothing is paid twice", async () => {
    st.rec = { text: "Contact: Ana; title CFO", empty: false };
    await post({ question: "Where do her deals stand?", contactId: PID });
    st.held.add(st.keys[0]!);
    const r = await post({ question: "Where do her deals stand?", contactId: PID });
    expect(r.status).toBe(409);
    expect((await r.json()).building).toBe(true);
    expect(st.only).toHaveBeenCalledTimes(1);
  });
  it("a deep question or a chat with no calls is not the record-only Ask", async () => {
    expect((await post({ question: "Where do her deals stand?", contactId: PID, deep: true })).status).toBe(400);
    await post({ question: "And then?", contactId: PID, chatId: "c1" });
    expect(st.only).not.toHaveBeenCalled();
    expect(st.ask).toHaveBeenCalledTimes(1);
  });
});

describe("ask route says whether a plain answer was saved (review round 61)", () => {
  it("saved: true when askCoach saved it; saved: false when its save failed", async () => {
    const ok = await (await post({ question: "What's blocking?", sessionIds: ["s1"] })).json();
    expect(ok).toMatchObject({ answer: "A.", chatId: "ch1", saved: true });
    st.saved = false;
    const lost = await (await post({ question: "What's blocking?", sessionIds: ["s1"] })).json();
    expect(lost).toMatchObject({ answer: "A.", chatId: null, saved: false });
  });
});
