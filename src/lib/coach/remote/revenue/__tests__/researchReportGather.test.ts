import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * What a research report reads (C-AI-31 / C-AI-11): the calls and the record through the caller's client, plus the
 * contacts as record lines. Pinned: any failed read is "failed" (never a shorter record passed off as the whole); a deal
 * or account the caller can't see is "hidden"; contacts are listed up to the cap and their ids kept for erasure; an
 * account report keeps every deal whose record it read.
 */
const st = vi.hoisted(() => ({
  dealCalls: { calls: [{ sessionId: "s1", startedAt: "t", version: 1, lines: [] }], linked: 1 } as unknown,
  record: { text: "Now: stage Open." } as unknown,
  contacts: [] as Array<{ id: string; name: string; title: string | null; role: string }>,
  contactsThrow: false,
  detail: null as unknown,
  detailThrow: false,
  accCalls: { linked: 2, calls: [] } as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ researchReportCoach: vi.fn() }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({ claimOnce: vi.fn(), releaseOnce: vi.fn(), releaseStaleOnce: vi.fn() }));
vi.mock("../dealCalls", () => ({ loadDealCalls: vi.fn(async () => st.dealCalls) }));
vi.mock("../accountCalls", () => ({ accountCalls: vi.fn(async () => st.accCalls) }));
vi.mock("../dealRecord", () => ({ loadDealRecord: vi.fn(async () => st.record), accountRecordText: vi.fn(() => "Account: Acme. 2 deals you can see.") }));
vi.mock("../accounts", () => {
  class AccountReadError extends Error {}
  return {
    AccountReadError,
    contactsOfDeal: vi.fn(async () => {
      if (st.contactsThrow) throw new AccountReadError("contacts: down");
      return st.contacts;
    }),
    accountDetail: vi.fn(async () => {
      if (st.detailThrow) throw new AccountReadError("account: down");
      return st.detail;
    }),
  };
});

import { gatherAccount, gatherDeal, type Gathered } from "../researchReportRun";
import { RESEARCH_CONTACTS } from "../researchReport";
const db = {} as never;

beforeEach(() => {
  st.dealCalls = { calls: [{ sessionId: "s1", startedAt: "t", version: 1, lines: [] }], linked: 1 };
  st.record = { text: "Now: stage Open." };
  st.contacts = [];
  st.contactsThrow = false;
  st.detail = { deals: [{ id: "d1" }, { id: "d2" }], contacts: [{ id: "k1", name: "Pat Lee", title: "CFO" }] };
  st.detailThrow = false;
  st.accCalls = { linked: 2, calls: [] };
});

describe("gatherDeal", () => {
  it("reads the calls, the record and the contacts, and keeps the ids it read", async () => {
    st.contacts = [{ id: "k1", name: "Pat Lee", title: "CFO", role: "decision_maker" }];
    const g = await gatherDeal(db, "d1");
    expect(g).toMatchObject({ linked: 1, prospectIds: ["d1"], contactIds: ["k1"] });
    expect((g as { recordText: string }).recordText).toBe("Now: stage Open.\n\nContacts:\n- Pat Lee, CFO (decision maker on the deal)");
  });
  it("lists contacts up to the cap and keeps only those ids", async () => {
    st.contacts = Array.from({ length: RESEARCH_CONTACTS + 5 }, (_, i) => ({ id: `k${i}`, name: `P${i}`, title: null, role: "other" }));
    const g = (await gatherDeal(db, "d1")) as { contactIds: string[]; recordText: string };
    expect(g.contactIds).toHaveLength(RESEARCH_CONTACTS);
    expect(g.recordText).toContain(`Contacts (the first ${RESEARCH_CONTACTS} by name; more are linked):`);
    // Review round 44: the total is the reader's own count, so it is not in the text the basis hashes.
    expect(g.recordText).not.toContain(String(RESEARCH_CONTACTS + 5));
  });
  it("a failed read of the calls, the record or the contacts is 'failed'; a deal they can't see is 'hidden'", async () => {
    st.dealCalls = "failed";
    expect(await gatherDeal(db, "d1")).toBe("failed");
    st.dealCalls = { calls: [], linked: 0 };
    st.record = "failed";
    expect(await gatherDeal(db, "d1")).toBe("failed");
    st.record = "hidden";
    expect(await gatherDeal(db, "d1")).toBe("hidden");
    st.record = { text: "Now: x" };
    st.contactsThrow = true;
    expect(await gatherDeal(db, "d1")).toBe("failed");
  });
});

describe("gatherAccount", () => {
  it("reads the account's record and contacts, and keeps every deal whose record it read", async () => {
    const g = await gatherAccount(db, "a1");
    expect(g).toMatchObject({ linked: 2, prospectIds: ["d1", "d2"], contactIds: ["k1"] });
    expect((g as { recordText: string }).recordText).toContain("Contacts:\n- Pat Lee, CFO");
  });
  // Review round 44: the account record read for a report is the reader-neutral one, and its basis is worked out once.
  it("asks for the reader-neutral account record, and carries the basis of what it read", async () => {
    const { accountRecordText } = await import("../dealRecord");
    const { researchBasis } = await import("../researchReport");
    const g = (await gatherAccount(db, "a1")) as Gathered;
    expect(vi.mocked(accountRecordText).mock.calls.at(-1)?.[1]).toEqual({ neutral: true });
    expect(g.basis).toBe(researchBasis(g.calls, g.recordText));
  });
  it("an account they can't see is 'hidden'; a failed read is 'failed'", async () => {
    st.detail = null;
    expect(await gatherAccount(db, "a1")).toBe("hidden");
    st.detail = { deals: [], contacts: [] };
    st.accCalls = { linked: 1, calls: "failed" };
    expect(await gatherAccount(db, "a1")).toBe("failed");
    st.accCalls = { linked: 1, calls: [] };
    st.detailThrow = true;
    expect(await gatherAccount(db, "a1")).toBe("failed");
  });
});
