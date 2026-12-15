import { describe, expect, it } from "vitest";
import { contactChange, sendContactChangeAlerts, whoToTell } from "../contactChange";

describe("contactChange (0487)", () => {
  it("a different title is a change; a first or the same title is not", () => {
    expect(contactChange("title", { text: "VP Sales" }, { text: "CRO" })).toBe("title");
    expect(contactChange("title", { text: "VP Sales" }, { text: null })).toBe("title");
    expect(contactChange("title", null, { text: "CRO" })).toBeNull();
    expect(contactChange("title", { text: " vp sales " }, { text: "VP Sales" })).toBeNull();
  });
  it("a move off an account is leaving; a first account is not", () => {
    expect(contactChange("account", { account_id: "a1" }, { account_id: "a2" })).toBe("left");
    expect(contactChange("account", { account_id: "a1" }, { account_id: null })).toBe("left");
    expect(contactChange("account", { account_id: null }, { account_id: "a1" })).toBeNull();
    expect(contactChange("account", { account_id: "a1" }, { account_id: "a1" })).toBeNull();
    expect(contactChange("email", { text: "a" }, { text: "b" })).toBeNull();
  });
});

describe("whoToTell (0487)", () => {
  const links = [{ prospectId: "d1", role: "champion" }, { prospectId: "d2", role: "user" }, { prospectId: "d3", role: "removed" }, { prospectId: "d4", role: "user" }];
  const deals = [
    { id: "d1", status: "open", repId: "r1", accountId: "a1" },
    { id: "d2", status: "open", repId: "r2", accountId: "a9" },
    { id: "d3", status: "open", repId: "r3", accountId: "a1" },
    { id: "d4", status: "won", repId: "r4", accountId: "a1" },
  ];
  it("a title change tells the rep of each open deal the contact is on, flagging the champion", () => {
    expect(whoToTell("title", links, deals, null, "someone")).toEqual([{ recipient: "r1", dealId: "d1", champion: true }, { recipient: "r2", dealId: "d2", champion: false }]);
  });
  it("leaving tells only deals at the account left; the person who made the change is not told", () => {
    expect(whoToTell("left", links, deals, "a1", "someone")).toEqual([{ recipient: "r1", dealId: "d1", champion: true }]);
    expect(whoToTell("left", links, deals, "a1", "r1")).toEqual([]);
  });
});

describe("sendContactChangeAlerts (0487)", () => {
  const admin = (over: { fail?: string; dup?: boolean } = {}) => {
    const inserts: unknown[] = [];
    const rows: Record<string, unknown[]> = {
      deal_contacts_current: [{ prospect_id: "d1", role: "champion" }],
      remote_prospects_current: [{ id: "d1", status: "open", rep_id: "r1", account_id: "a1" }],
      profiles: [{ id: "r1", status: "active" }],
    };
    const db = {
      from: (t: string) => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "limit", "order", "range"]) q[m] = () => q;
        q.then = (r: (v: unknown) => unknown) => r(over.fail === t ? { data: null, error: { message: "x" } } : { data: rows[t] ?? [], error: null });
        q.insert = async (row: unknown) => (inserts.push(row), over.dup ? { error: { code: "23505", message: "dup" } } : { error: null });
        return q;
      },
    };
    return { db: db as never, inserts };
  };
  it("tells the rep with ids only, once per deal and event", async () => {
    const a = admin();
    expect(await sendContactChangeAlerts(a.db, { companyId: "co1", contactId: "c1", eventId: "9", change: "left", leftAccount: "a1", actor: "x" })).toBe(1);
    expect(a.inserts).toEqual([{ company_id: "co1", recipient_id: "r1", agent_id: "r1", type: "contact_changed", payload: { deal_id: "d1", contact_id: "c1", event_id: "9", change: "left", champion: true } }]);
    const b = admin({ dup: true });
    expect(await sendContactChangeAlerts(b.db, { companyId: "co1", contactId: "c1", eventId: "9", change: "left", leftAccount: "a1", actor: "x" })).toBe(0);
  });
  it("a failed read is null, never a throw", async () => {
    expect(await sendContactChangeAlerts(admin({ fail: "remote_prospects_current" }).db, { companyId: "co1", contactId: "c1", eventId: "9", change: "title", leftAccount: null, actor: "x" })).toBeNull();
  });
});
