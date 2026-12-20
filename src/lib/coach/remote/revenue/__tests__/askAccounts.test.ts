import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ askCoachTurn: vi.fn() }));
vi.mock("../accounts", async () => {
  class AccountReadError extends Error {}
  return { AccountReadError, listAccounts: vi.fn() };
});

import { askCoachTurn } from "@/lib/claude";
import { AccountReadError, listAccounts, type AccountRow } from "../accounts";
import { ACCOUNTS_CAP, askAccounts, buildAccountsContext, resolveAccountCitations } from "../askAccounts";

/**
 * C-AI-34: Ask across accounts. Pinned: the context carries the list's facts and each account's open deals; [A#]
 * resolves only to real accounts; a failed read stops before the paid AI call; a suppressed coach says so; the list is
 * capped and the answer says so; the scope goes to listAccounts unchanged (the caller's RLS decides what's in it).
 */
const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const acc = (id: string, over: Partial<AccountRow> = {}): AccountRow => ({
  id, name: `Acct ${id}`, createdAt: "2026-11-01T00:00:00Z", openDeals: 1, openAmount: 5000, wonDeals: 2, lostDeals: 1,
  lastCallAt: "2026-12-01T10:00:00Z", lastReplyAt: null, contacts: 1, reps: ["r1"], activity: { level: "low", score: 3, calls90: 1 }, disengaging: null, wonAt: null, wonAmount: 0, renewalDueOn: null, churned: false, ...over,
});
function db(deals: { data?: unknown[]; error?: unknown }) {
  const q: Record<string, unknown> = {};
  let lim = Infinity;
  for (const m of ["select", "in", "eq", "order"]) q[m] = () => q;
  q.limit = (n: number) => ((lim = n), q);
  q.then = (r: (v: unknown) => unknown) => r({ data: (deals.data ?? []).slice(0, lim), error: deals.error ?? null });
  q.range = async (f: number, t: number) => (deals.error ? { data: null, error: deals.error } : { data: (deals.data ?? []).slice(f, t + 1), error: null });
  return { from: vi.fn(() => q) } as never;
}
beforeEach(() => vi.clearAllMocks());

describe("buildAccountsContext / resolveAccountCitations", () => {
  it("C-ACCT-10: carries the list's disengaging verdict, and nothing when there is none", () => {
    const { text } = buildAccountsContext([acc("a1", { disengaging: { quietDays: 41, callsBefore: 3 } }), acc("a2")], new Map());
    expect(text).toContain("disengaging: 3 two-way calls in the 30 to 120 days before, none and no reply in the last 41 days");
    expect(text.match(/disengaging:/g)).toHaveLength(1);
  });
  it("numbers each account with its facts and open deals; more than five deals are counted, not listed", () => {
    const deals = new Map([["a1", Array.from({ length: 7 }, (_, i) => ({ account_id: "a1", name: `Deal ${i}`, stage_label: "Demo", amount: "1200", close_date: null }))]]);
    const { text, refs } = buildAccountsContext([acc("a1"), acc("a2", { openDeals: 0, lastReplyAt: "2026-12-05T00:00:00Z" })], deals);
    expect(text).toContain("[A1] Acct a1 — open deals: 1 ($5000) · won: 2 · lost: 1 · contacts: 1");
    expect(text).toContain('open deal: Deal 0, stage "Demo", $1200, close not set');
    expect(text).not.toContain("Deal 5");
    expect(text).toContain("(2 more open deals not listed)");
    expect(text).toContain("[A2] Acct a2 — open deals: 0 · won");
    expect(text).toContain("last customer reply or meeting (logged by another tool): 2026-12-05");
    expect(resolveAccountCitations("Quiet [A2], big [A1], again [A2], fake [A9]", refs)).toEqual([
      { ref: 2, accountId: "a2", name: "Acct a2" },
      { ref: 1, accountId: "a1", name: "Acct a1" },
    ]);
  });
});

describe("askAccounts", () => {
  it("answers over the caller's accounts with citations; the scope goes to listAccounts as asked", async () => {
    mock(listAccounts).mockResolvedValue({ accounts: [acc("a1")], capped: false });
    mock(askCoachTurn).mockResolvedValue({ text: "Acct a1 is the one [A1].", suppressed: false });
    const r = await askAccounts({ db: db({ data: [] }), companyId: "co", me: "u1", scope: "team", question: "Which?" });
    expect(mock(listAccounts).mock.calls[0]!.slice(1, 3)).toEqual(["u1", "team"]);
    expect(r).toEqual({ ok: true, suppressed: false, answer: "Acct a1 is the one [A1].", citations: [{ ref: 1, accountId: "a1", name: "Acct a1" }], accounts: 1, capped: false });
  });
  it("a failed accounts or deals read stops before the AI call", async () => {
    mock(listAccounts).mockRejectedValue(new AccountReadError("x"));
    expect(await askAccounts({ db: db({}), companyId: "co", me: "u1", scope: "mine", question: "Which?" })).toMatchObject({ ok: false, status: 500 });
    mock(listAccounts).mockResolvedValue({ accounts: [acc("a1")], capped: false });
    expect(await askAccounts({ db: db({ error: { message: "boom" } }), companyId: "co", me: "u1", scope: "mine", question: "Which?" })).toMatchObject({ ok: false, status: 500 });
    expect(askCoachTurn).not.toHaveBeenCalled();
  });
  it("no accounts is a 400; a suppressed coach is said; more than the cap is capped", async () => {
    mock(listAccounts).mockResolvedValue({ accounts: [], capped: false });
    expect(await askAccounts({ db: db({}), companyId: "co", me: "u1", scope: "mine", question: "Which?" })).toMatchObject({ ok: false, status: 400 });
    mock(listAccounts).mockResolvedValue({ accounts: Array.from({ length: ACCOUNTS_CAP + 5 }, (_, i) => acc(`a${i}`)), capped: false });
    mock(askCoachTurn).mockResolvedValue({ text: "", suppressed: true });
    expect(await askAccounts({ db: db({}), companyId: "co", me: "u1", scope: "mine", question: "Which?" })).toEqual({ ok: true, suppressed: true });
    mock(askCoachTurn).mockResolvedValue({ text: "ok", suppressed: false });
    const r = await askAccounts({ db: db({}), companyId: "co", me: "u1", scope: "mine", question: "Which?" });
    expect(r).toMatchObject({ accounts: ACCOUNTS_CAP, capped: true });
    expect(String(mock(askCoachTurn).mock.calls.at(-1)![0].userMessage)).toContain(`the ${ACCOUNTS_CAP} with the most recent contact`);
  });
  it("C-AI-35: only the filtered accounts are asked about; an id the caller cannot read is not added", async () => {
    mock(listAccounts).mockResolvedValue({ accounts: [acc("a1"), acc("a2"), acc("a3")], capped: false });
    mock(askCoachTurn).mockResolvedValue({ text: "This one [A1].", suppressed: false });
    const r = await askAccounts({ db: db({}), companyId: "co", me: "u1", scope: "team", question: "Which?", only: ["a3", "zz"] });
    expect(r).toMatchObject({ ok: true, accounts: 1, citations: [{ ref: 1, accountId: "a3", name: "Acct a3" }] });
    // The named ids go to listAccounts, which reads them by id (a searched account past the list cap still counts).
    expect(mock(listAccounts).mock.calls.at(-1)!.slice(1)).toEqual(["u1", "team", undefined, ["a3", "zz"]]);
    const msg = String(mock(askCoachTurn).mock.calls.at(-1)![0].userMessage);
    expect(msg).toContain("Acct a3");
    expect(msg).not.toContain("Acct a1");
    vi.clearAllMocks();
    mock(listAccounts).mockResolvedValue({ accounts: [acc("a1")], capped: false });
    expect(await askAccounts({ db: db({}), companyId: "co", me: "u1", scope: "team", question: "Which?", only: ["zz"] })).toMatchObject({ ok: false, status: 400 });
    expect(askCoachTurn).not.toHaveBeenCalled();
  });
  it("reads every open deal of the asked accounts, past 1,000 (review 2026-12-20)", async () => {
    mock(listAccounts).mockResolvedValue({ accounts: [acc("a1", { openDeals: 1200 }), acc("a2")], capped: false });
    mock(askCoachTurn).mockResolvedValue({ text: "Fine.", suppressed: false });
    const deals = [
      ...Array.from({ length: 1200 }, (_, i) => ({ account_id: "a1", name: `Big ${i}`, stage_label: "Demo", amount: "1", close_date: "2026-12-21" })),
      { account_id: "a2", name: "Small one", stage_label: "Demo", amount: "9", close_date: "2027-01-05" },
    ];
    await askAccounts({ db: db({ data: deals }), companyId: "co", me: "u1", scope: "team", question: "Which?" });
    const msg = String(mock(askCoachTurn).mock.calls.at(-1)![0].userMessage);
    expect(msg).toContain("Small one");
    expect(msg).toContain("(1195 more open deals not listed)");
  });
});
