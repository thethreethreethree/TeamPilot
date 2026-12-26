import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-AI-36 (Gong builder 4): a contact's record for Ask — the contact page's reader (contactDetail, mocked here; it has its
 * own tests) plus the emails, messages and meetings logged with them, read through the asker's client. A contact they
 * can't see is "hidden"; any failed read is "failed", never a partial record. No email address or phone number goes in.
 */
const st = vi.hoisted(() => ({ detail: null as unknown, throws: null as Error | null }));
vi.mock("../accounts", async (orig) => {
  const actual = await orig<typeof import("../accounts")>();
  return {
    ...actual,
    contactDetail: vi.fn(async () => {
      if (st.throws) throw st.throws;
      return st.detail;
    }),
  };
});
import { contactRecordText, loadContactRecord, CONTACT_LIMITS } from "../dealRecord";
import { AccountReadError } from "../accounts";

const DETAIL = {
  contact: { id: "c1", name: "Dana Ruiz", title: "CFO", rank: "c_level", accountId: "a1", email: "dana@acme.test", phone: "+1 555 0100", createdAt: "2026-10-01T00:00:00Z" },
  account: { id: "a1", name: "Acme" },
  deals: [{ id: "d1", name: "Acme renewal", status: "open", stage: "Proposal", amount: 25000, closeDate: "2027-01-15", role: "decision_maker" }],
  dealNames: { d1: "Acme renewal", d2: "Acme pilot" },
  timeline: [
    { kind: "call", at: "2026-12-10T10:00:00Z", sessionId: "s1", label: "Pricing", channel: "video" },
    { kind: "change", at: "2026-12-05T10:00:00Z", what: "phone" },
    { kind: "change", at: "2026-12-04T10:00:00Z", what: "title" },
    { kind: "deal", at: "2026-12-01T10:00:00Z", dealId: "d2", role: "removed" },
    { kind: "deal", at: "2026-11-20T10:00:00Z", dealId: "d1", role: "decision_maker" },
  ],
  timelineTotal: 5,
};

function fakeDb(res: { data: unknown; error: unknown }) {
  const calls: Array<[string, unknown[]]> = [];
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) chain[m] = (...a: unknown[]) => (calls.push([m, a]), m === "limit" ? Promise.resolve(res) : chain);
  return { db: { from: (t: string) => (calls.push(["from", [t]]), chain) } as never, calls };
}

beforeEach(() => {
  st.detail = DETAIL;
  st.throws = null;
});

describe("contactRecordText", () => {
  it("allowed: who they are, their deals with their role, deal and title moments, logged items with the deal named", () => {
    const t = contactRecordText({ ...DETAIL, activities: [{ kind: "email_received", occurred_at: "2026-12-06T09:00:00Z", source: "HubSpot", prospect_id: "d1" }] });
    expect(t).toContain("Contact: Dana Ruiz; title CFO; account Acme.");
    expect(t).toContain("- Acme renewal: their role Decision maker; stage Proposal (open); amount 25,000; close date 2027-01-15");
    expect(t).toContain("- 2026-12-04: title changed");
    expect(t).toContain("- 2026-12-01: taken off Acme pilot");
    expect(t).toContain("- 2026-11-20: Decision maker on Acme renewal");
    expect(t).toContain("- 2026-12-06: Email received from the customer on Acme renewal (logged by HubSpot)");
    // A phone edit is not a moment for the coach, and the address and number never go in.
    expect(t).not.toMatch(/phone|dana@acme|555/i);
    expect(t.match(/^- 2026-12-0[45]: /gm)).toHaveLength(1);
  });
  it("an empty part says none, and a cut list says it is cut", () => {
    const t = contactRecordText({ contact: { name: "Dana", title: null }, account: null, deals: [], dealNames: {}, timeline: [], activities: [] });
    expect(t).toContain("title not set; account none");
    expect(t.match(/- none/g)?.length).toBe(3);
    const cut = contactRecordText({ ...DETAIL, timelineCut: true, activities: [{ kind: "meeting_held", occurred_at: "2026-12-06T09:00:00Z", source: "Zoom", prospect_id: "d9" }], activitiesCut: true });
    expect(cut).toContain("Changes (newest first; older ones not listed):");
    expect(cut).toContain("the latest 1, older ones not listed");
    expect(cut).toContain("Meeting held on a deal (logged by Zoom)");
  });
});

describe("loadContactRecord", () => {
  it("allowed: reads the logged items with this contact through the asker's client, one more than shown", async () => {
    const rows = Array.from({ length: CONTACT_LIMITS.activities + 1 }, (_, i) => ({ kind: "email_sent", occurred_at: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T09:00:00Z`, source: "Gmail", prospect_id: "d1" }));
    const { db, calls } = fakeDb({ data: rows, error: null });
    const r = await loadContactRecord(db, "c1");
    expect(r).not.toBe("failed");
    expect(calls).toContainEqual(["from", ["deal_activities"]]);
    expect(calls).toContainEqual(["eq", ["contact_id", "c1"]]);
    expect(calls).toContainEqual(["limit", [CONTACT_LIMITS.activities + 1]]);
    const text = (r as { text: string }).text;
    expect(text).toContain(`the latest ${CONTACT_LIMITS.activities}, older ones not listed`);
    expect(text.match(/Email sent to the customer/g)?.length).toBe(CONTACT_LIMITS.activities);
  });
  it("refused: a contact the asker can't see is hidden; a failed read of either part is failed", async () => {
    st.detail = null;
    expect(await loadContactRecord(fakeDb({ data: [], error: null }).db, "c1")).toBe("hidden");
    st.detail = DETAIL;
    expect(await loadContactRecord(fakeDb({ data: null, error: { message: "boom" } }).db, "c1")).toBe("failed");
    st.throws = new AccountReadError("contact: boom");
    expect(await loadContactRecord(fakeDb({ data: [], error: null }).db, "c1")).toBe("failed");
  });
});

describe("loadContactRecord empty (C-AI-36, 2026-12-26)", () => {
  const bare = { ...DETAIL, deals: [], timeline: [{ kind: "call", at: "2026-12-10T10:00:00Z", sessionId: "s1", label: null, channel: null }, { kind: "change", at: "2026-12-05T10:00:00Z", what: "phone" }], timelineTotal: 2 };
  it("empty: no deal, no deal or title/account change and nothing logged; a phone edit or a call is not a record to ask about", async () => {
    st.detail = bare;
    expect(await loadContactRecord(fakeDb({ data: [], error: null }).db, "c1")).toMatchObject({ empty: true });
  });
  it("not empty: any one of a deal, a deal moment, a title change or a logged item", async () => {
    expect(await loadContactRecord(fakeDb({ data: [], error: null }).db, "c1")).toMatchObject({ empty: false });
    st.detail = { ...bare, timeline: [{ kind: "deal", at: "2026-12-01T10:00:00Z", dealId: "d2", role: "removed" }] };
    expect(await loadContactRecord(fakeDb({ data: [], error: null }).db, "c1")).toMatchObject({ empty: false });
    st.detail = { ...bare, timeline: [{ kind: "change", at: "2026-12-04T10:00:00Z", what: "title" }] };
    expect(await loadContactRecord(fakeDb({ data: [], error: null }).db, "c1")).toMatchObject({ empty: false });
    st.detail = bare;
    expect(await loadContactRecord(fakeDb({ data: [{ kind: "meeting", occurred_at: "2026-12-06T09:00:00Z", source: "Calendar", prospect_id: "d1" }], error: null }).db, "c1")).toMatchObject({ empty: false });
  });
});
