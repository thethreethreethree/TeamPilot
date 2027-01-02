import { describe, it, expect } from "vitest";
import type { ProspectRow } from "../../prospects";
import type { AgentRow } from "../../engage/agents";
import { accountActingDeal, accountQuietFireKey, accountQuietFires, quietAccounts, readAccountCalls } from "../accountQuiet";

/**
 * C-AI-60 accounts (2027-01-02): an agent on an account turning Disengaging. Pinned: the verdict is activity.ts's own
 * (engaged before, quiet for 30 days, a live relationship); a logged reply counts as contact; one deal acts for the
 * account (the open deal with most at stake, else the latest won); once per agent and quiet spell; only its own kind; a
 * failed activity read is null, never "no calls".
 */
const TODAY = "2026-12-31T12:00:00.000Z";
const daysAgo = (n: number) => new Date(Date.parse(TODAY) - n * 86_400_000).toISOString();
const deal = (o: Partial<ProspectRow>): ProspectRow =>
  ({ id: "d1", repId: "r1", name: null, organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, closeDate: null, lastCallAt: null, lastReplyAt: null, lastMeetingAt: null, callCount: 0, createdAt: daysAgo(200), openTodos: 0, nextTodo: null, accountId: "a1", ...o }) as ProspectRow;
const agent = (id: string, kind: string): AgentRow => ({ id, company_id: "co1", owner_id: "u1", name: id, trigger: { kind } as AgentRow["trigger"], actions: [{ kind: "brief" }] });
const engagedThenQuiet = [daysAgo(40), daysAgo(60), daysAgo(90)];

describe("accountActingDeal", () => {
  it("picks the open deal with the largest amount, then the newest, then the lowest id", () => {
    expect(accountActingDeal([deal({ id: "a", amount: 100 }), deal({ id: "b", amount: 500 }), deal({ id: "c", amount: null })])!.id).toBe("b");
    expect(accountActingDeal([deal({ id: "a", amount: 5, createdAt: daysAgo(10) }), deal({ id: "b", amount: 5, createdAt: daysAgo(3) })])!.id).toBe("b");
    expect(accountActingDeal([deal({ id: "z", amount: 5 }), deal({ id: "y", amount: 5 })])!.id).toBe("y");
  });
  it("with nothing open, the won deal closed last; with neither, null", () => {
    expect(accountActingDeal([deal({ id: "w1", status: "won", closedAt: daysAgo(100) }), deal({ id: "w2", status: "won", closedAt: daysAgo(20) }), deal({ id: "l", status: "lost" })])!.id).toBe("w2");
    expect(accountActingDeal([deal({ id: "l", status: "lost" })])).toBeNull();
  });
});

describe("quietAccounts", () => {
  it("judges an account engaged before and quiet for 30 days Disengaging, acting through its top open deal", () => {
    const q = quietAccounts([deal({ id: "small", amount: 10 }), deal({ id: "big", amount: 900 })], new Map([["a1", engagedThenQuiet]]), TODAY);
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ accountId: "a1", lastContact: daysAgo(40), verdict: { quietDays: 40, callsBefore: 3 } });
    expect(q[0]!.deal.id).toBe("big");
  });
  it("a recent call, a recent logged reply, too few earlier calls, a lost-only account or a deal with no account is not Disengaging", () => {
    expect(quietAccounts([deal({})], new Map([["a1", [...engagedThenQuiet, daysAgo(5)]]]), TODAY)).toEqual([]);
    expect(quietAccounts([deal({ lastReplyAt: daysAgo(3) })], new Map([["a1", engagedThenQuiet]]), TODAY)).toEqual([]);
    expect(quietAccounts([deal({})], new Map([["a1", [daysAgo(40)]]]), TODAY)).toEqual([]);
    expect(quietAccounts([deal({ status: "lost" })], new Map([["a1", engagedThenQuiet]]), TODAY)).toEqual([]);
    expect(quietAccounts([deal({ accountId: null })], new Map([["a1", engagedThenQuiet]]), TODAY)).toEqual([]);
  });
  it("a customer with nothing open acts through its latest won deal; an older logged reply is the last contact when newer than the calls", () => {
    const q = quietAccounts([deal({ id: "w", status: "won", closedAt: daysAgo(150), lastReplyAt: daysAgo(35) })], new Map([["a1", engagedThenQuiet]]), TODAY);
    expect(q[0]!.deal.id).toBe("w");
    expect(q[0]!.lastContact).toBe(daysAgo(35));
  });
});

describe("accountQuietFires", () => {
  const q = quietAccounts([deal({ id: "big", amount: 9 })], new Map([["a1", engagedThenQuiet]]), TODAY);
  it("fires each account-Disengaging agent once per quiet spell, on the acting deal, and no other kind", () => {
    const fires = accountQuietFires([agent("g1", "account_disengaging"), agent("g2", "deal_gone_quiet")], q, new Set());
    expect(fires).toEqual([{ agent: expect.objectContaining({ id: "g1" }), prospectId: "big", fireKey: accountQuietFireKey("a1", daysAgo(40)) }]);
  });
  it("a fire already claimed is left out; a new quiet spell (newer last contact) is a new key", () => {
    const key = accountQuietFireKey("a1", daysAgo(40));
    expect(accountQuietFires([agent("g1", "account_disengaging")], q, new Set([`g1|${key}`]))).toEqual([]);
    expect(accountQuietFireKey("a1", daysAgo(31))).not.toBe(key);
    expect(key.length).toBeLessThanOrEqual(200);
  });
});

describe("readAccountCalls", () => {
  const admin = (pages: Array<{ data: unknown[] | null; error: { message: string } | null }>) => {
    const asked: unknown[] = [];
    const q = { order: () => q, range: async () => pages.shift() ?? { data: [], error: null } };
    return { asked, db: { rpc: (_n: string, args: unknown) => (asked.push(args), q) } };
  };
  it("groups call times by account, in chunks of 150", async () => {
    const ids = Array.from({ length: 151 }, (_, i) => `acc${i}`);
    const { db, asked } = admin([{ data: [{ account_id: "acc0", session_id: "s1", call_at: daysAgo(40) }, { account_id: "acc0", session_id: "s2", call_at: daysAgo(60) }], error: null }, { data: [], error: null }]);
    const got = await readAccountCalls(db as never, ids);
    expect(got!.get("acc0")).toEqual([daysAgo(40), daysAgo(60)]);
    expect(asked.map((a) => (a as { p_accounts: string[] }).p_accounts.length)).toEqual([150, 1]);
  });
  it("a failed read is null, never an account with no calls", async () => {
    const { db } = admin([{ data: null, error: { message: "boom" } }]);
    expect(await readAccountCalls(db as never, ["acc0"])).toBeNull();
  });
});
