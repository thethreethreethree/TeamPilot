import { describe, it, expect, vi, beforeEach } from "vitest";

/** Saved documents (Phase 22b, F13.11; 0427): the rules in coachDocuments.ts, against a fake admin client. */
vi.mock("server-only", () => ({}));
const getSession = vi.fn();
vi.mock("@/lib/data/salesCoach", () => ({ getSession: (...a: unknown[]) => getSession(...a) }));
vi.mock("@/lib/coach/v5/salesOnly", () => ({ isSalesCall: (k: string) => k === "sales" }));
const hidden = vi.fn(async () => new Set<string>());
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: (...a: unknown[]) => hidden(...(a as [])) }));
const askCoach = vi.fn();
const askCoachDeep = vi.fn();
vi.mock("../askCoach", () => ({ askCoach: (a: unknown) => askCoach(a), askCoachDeep: (a: unknown) => askCoachDeep(a), DEEP_BATCH: 10, DEEP_MAX: 50 }));

type Row = Record<string, unknown>;
const db = { docs: [] as Row[], versions: [] as Row[], inserts: [] as Array<{ table: string; row: Row }>, versionInsertError: null as null | { code: string } };
function query(table: string) {
  const filters: Array<[string, unknown]> = [];
  let pending: Row | null = null;
  const rows = () => (table === "coach_documents" ? db.docs : db.versions).filter((r) => filters.every(([k, v]) => r[k] === v));
  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push([k, v]), q),
    in: () => q,
    order: () => q,
    limit: () => q,
    insert: (row: Row) => {
      db.inserts.push({ table, row });
      pending = row;
      return q;
    },
    maybeSingle: async () => {
      if (pending) {
        if (table === "coach_document_versions" && db.versionInsertError) return { data: null, error: db.versionInsertError };
        const saved = { id: "doc-new", created_at: "2026-12-05T10:00:00Z", ...pending };
        return { data: saved, error: null };
      }
      const all = rows().sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0));
      return { data: all[0] ?? null, error: null };
    },
    then: (res: (v: unknown) => void) => res({ data: pending ? null : rows(), error: db.versionInsertError && pending ? db.versionInsertError : null }),
  };
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (t: string) => query(t) }) }));

import { keepCitations, plainCitations, revisionQuestion, reviseDocument, saveDocument, MAX_VERSIONS } from "../coachDocuments";

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const callerDb = {} as never;
beforeEach(() => {
  db.docs = [];
  db.versions = [];
  db.inserts = [];
  db.versionInsertError = null;
  getSession.mockReset().mockImplementation(async (id: string) => ({ sessionKind: "sales", clientLabel: id === S1 ? "Acme" : "Bolt", startedAt: "2026-11-20T10:00:00Z" }));
  hidden.mockReset().mockResolvedValue(new Set());
  askCoach.mockReset();
  askCoachDeep.mockReset();
});

describe("pure helpers", () => {
  it("plainCitations writes each resolved [n] as (call, time) and leaves others", () => {
    expect(plainCitations("Price came up [1] and [9].", [{ ref: 1, sessionId: S1, seq: 4, atMs: 65000 }], () => "Acme (2026-11-20)")).toBe("Price came up (Acme (2026-11-20), 1:05) and [9].");
  });
  it("keepCitations keeps only well-formed citations into the document's own calls", () => {
    const kept = keepCitations([{ ref: 1, sessionId: S1, seq: 2, atMs: 10 }, { ref: 2, sessionId: "other", seq: 2, atMs: 10 }, { ref: "x", sessionId: S1, seq: 1 }, null], [S1]);
    expect(kept).toEqual([{ ref: 1, sessionId: S1, seq: 2, atMs: 10 }]);
    expect(keepCitations("nope", [S1])).toEqual([]);
  });
  it("the revision question carries the instruction, the no-new-facts rule and the old text", () => {
    const q = revisionQuestion("shorter", "Old text (Acme, 1:05)");
    expect(q).toMatch(/Instruction: shorter/);
    expect(q).toMatch(/Never add a fact/);
    expect(q).toMatch(/Old text \(Acme, 1:05\)$/);
  });
});

describe("saveDocument", () => {
  it("opens every call as the caller, then writes the document and version 1 (no instruction)", async () => {
    const r = await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: " Pricing objections ", sessionIds: [S1, S2, S1], content: "They balk at setup [1].", citations: [{ ref: 1, sessionId: S1, seq: 3, atMs: 1000 }] });
    expect(r).toEqual({ ok: true, id: "doc-new" });
    expect(getSession).toHaveBeenCalledTimes(2);
    expect(db.inserts[0]).toEqual({ table: "coach_documents", row: { company_id: "co", owner_id: "u", title: "Pricing objections", session_ids: [S1, S2] } });
    expect(db.inserts[1]!.row).toMatchObject({ document_id: "doc-new", version: 1, instruction: null, created_by: "u", content: "They balk at setup [1]." });
  });
  it("a call the caller can't open, a non-sales call, or a hidden call is refused before any write", async () => {
    getSession.mockResolvedValueOnce(null);
    expect(await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: "T", sessionIds: [S1], content: "x", citations: [] })).toMatchObject({ ok: false, status: 404 });
    getSession.mockResolvedValueOnce({ sessionKind: "meeting", clientLabel: null, startedAt: "2026-11-20T10:00:00Z" });
    expect(await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: "T", sessionIds: [S1], content: "x", citations: [] })).toMatchObject({ ok: false, status: 409 });
    hidden.mockResolvedValueOnce(new Set([S1]));
    expect(await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: "T", sessionIds: [S1], content: "x", citations: [] })).toMatchObject({ ok: false, status: 404 });
    expect(db.inserts).toEqual([]);
  });
  it("no title, empty content, or more than 50 calls is a 400", async () => {
    expect(await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: "  ", sessionIds: [S1], content: "x", citations: [] })).toMatchObject({ status: 400 });
    expect(await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: "T", sessionIds: [S1], content: " ", citations: [] })).toMatchObject({ status: 400 });
    const many = Array.from({ length: 51 }, (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`);
    expect(await saveDocument({ db: callerDb, companyId: "co", userId: "u", title: "T", sessionIds: many, content: "x", citations: [] })).toMatchObject({ status: 400 });
    expect(db.inserts).toEqual([]);
  });
});

describe("reviseDocument", () => {
  const seed = (ids: string[], version = 1) => {
    db.docs = [{ id: "d1", company_id: "co", owner_id: "u", session_ids: ids }];
    db.versions = [{ document_id: "d1", company_id: "co", version, content: "Setup fee hurts [1].", citations: [{ ref: 1, sessionId: S1, seq: 3, atMs: 65000 }] }];
  };
  it("rewrites the latest version from the same calls and appends the next version with its instruction", async () => {
    seed([S1, S2]);
    askCoach.mockResolvedValue({ ok: true, suppressed: false, chatId: null, answer: "Shorter: setup fee [2].", citations: [{ ref: 2, sessionId: S2, seq: 1, atMs: 0 }] });
    const r = await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "shorter" });
    expect(r).toMatchObject({ ok: true, suppressed: false, version: { version: 2, instruction: "shorter", content: "Shorter: setup fee [2]." } });
    const asked = askCoach.mock.calls[0]![0] as { sessionIds: string[]; question: string; save: boolean };
    expect(asked.sessionIds).toEqual([S1, S2]);
    expect(asked.save).toBe(false);
    expect(asked.question).toMatch(/Setup fee hurts \(Acme \(2026-11-20\), 1:05\)/); // old [1] written out, not reused
    expect(db.inserts.at(-1)!.row).toMatchObject({ document_id: "d1", version: 2, instruction: "shorter", created_by: "u" });
    expect(askCoachDeep).not.toHaveBeenCalled();
  });
  it("a document over more than 10 calls is revised with a deep read", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`);
    seed(ids);
    askCoachDeep.mockResolvedValue({ ok: true, suppressed: false, chatId: null, answer: "Deep.", citations: [] });
    await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "add pricing" });
    expect(askCoachDeep).toHaveBeenCalledTimes(1);
    expect(askCoach).not.toHaveBeenCalled();
  });
  it("someone else's document is not found; nothing is read or written", async () => {
    seed([S1]);
    db.docs[0]!.owner_id = "other";
    expect(await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "shorter" })).toMatchObject({ ok: false, status: 404 });
    expect(askCoach).not.toHaveBeenCalled();
    expect(db.inserts).toEqual([]);
  });
  it("at the version cap it refuses before the AI call", async () => {
    seed([S1], MAX_VERSIONS);
    expect(await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "shorter" })).toMatchObject({ ok: false, status: 409 });
    expect(askCoach).not.toHaveBeenCalled();
  });
  it("AI off for the company: suppressed, nothing written", async () => {
    seed([S1]);
    askCoach.mockResolvedValue({ ok: true, suppressed: true, chatId: null, answer: null, citations: [] });
    expect(await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "shorter" })).toEqual({ ok: true, suppressed: true });
    expect(db.inserts).toEqual([]);
  });
  it("two revisions at once: the second is told to reload (unique version)", async () => {
    seed([S1]);
    askCoach.mockResolvedValue({ ok: true, suppressed: false, chatId: null, answer: "x", citations: [] });
    db.versionInsertError = { code: "23505" };
    expect(await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "shorter" })).toMatchObject({ ok: false, status: 409 });
  });
  it("a too-short instruction is a 400 before anything is read", async () => {
    expect(await reviseDocument({ db: callerDb, companyId: "co", userId: "u", documentId: "d1", instruction: "x" })).toMatchObject({ ok: false, status: 400 });
  });
});
