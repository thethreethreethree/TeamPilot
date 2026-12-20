import { describe, it, expect } from "vitest";
import { accountsCsv, contactsCsv, dealContactsCsv, dealFieldCells, dealsCsv, parseRecordsAfter, recordsReadmeLines } from "../companyRecords";

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";

describe("companyRecords", () => {
  it("parses a page marker per kind and refuses anything else", () => {
    expect(parseRecordsAfter("deals", null)).toBeNull();
    expect(parseRecordsAfter("deals", ID.toUpperCase())).toEqual({ id: ID });
    expect(parseRecordsAfter("deals", `${ID}|${ID2}`)).toBe("bad");
    expect(parseRecordsAfter("deal_contacts", `${ID}|${ID2}`)).toEqual({ deal: ID, contact: ID2 });
    expect(parseRecordsAfter("deal_contacts", ID)).toBe("bad");
    expect(parseRecordsAfter("accounts", `${ID},id.gt.0`)).toBe("bad");
  });

  it("writes each CSV with its header, blanks for missing values, and formula cells guarded", () => {
    const deals = dealsCsv([{ id: ID, name: "=HYPERLINK(1)", organization: null, rep: "Dana", accountId: null, status: "won", stage: "Closed", amount: 1200.5, closeDate: null, nextCallDate: null, source: null, callCount: 3, lastCallAt: null, createdAt: "2026-11-01" }]);
    expect(deals.split(/\r?\n/)[0]).toBe("deal_id,name,organization,rep,account_id,status,stage,amount,close_date,next_call_date,source,calls,last_call_at,created_at");
    expect(deals).toContain("1200.5");
    expect(deals).not.toMatch(/,=HYPERLINK/);
    expect(accountsCsv([{ id: ID, name: "Acme", createdAt: "2026-11-01" }]).split(/\r?\n/)[0]).toBe("account_id,name,created_at");
    expect(contactsCsv([{ id: ID, name: "Pat", title: null, email: "pat@acme.test", phone: null, accountId: ID2, createdAt: "x" }])).toContain("pat@acme.test");
    expect(dealContactsCsv([{ dealId: ID, contactId: ID2, role: "champion", addedAt: "x" }])).toContain(`${ID},${ID2},champion`);
  });

  it("counts each kind for the README", () => {
    const lines = recordsReadmeLines({ deals: [{} as never, {} as never], accounts: [{} as never], contacts: [], deal_contacts: [] });
    expect(lines[0]).toContain("2 deals");
    expect(lines[1]).toContain("1 account.");
    expect(lines[2]).toContain("0 contacts");
  });

  it("gives each company field a column, the person's value before the AI's, and drops an AI answer from a hidden call", () => {
    const views = [
      { fieldId: "budget", state: "written", value: { number: 25000 }, ai: { value: { number: 1 }, cites: [] }, validatedBy: null, at: null },
      { fieldId: "champion", state: "suggested", value: null, ai: { value: { yes: true }, cites: [{ sessionId: "s1" }] }, validatedBy: null, at: null },
      { fieldId: "pain", state: "suggested", value: null, ai: { value: { text: "slow installs" }, cites: [{ sessionId: "hid" }] }, validatedBy: null, at: null },
      { fieldId: "empty", state: "empty", value: null, ai: null, validatedBy: null, at: null },
    ] as never;
    const cells = dealFieldCells(views, new Set(["hid"]));
    expect(cells).toEqual({ budget: "25000", champion: "Yes" });
    const csv = dealsCsv(
      [{ id: ID, name: "A", organization: null, rep: null, accountId: null, status: "open", stage: null, amount: null, closeDate: null, nextCallDate: null, source: null, callCount: 0, lastCallAt: null, createdAt: "x", fields: cells }],
      [{ id: "budget", name: "Budget" }, { id: "champion", name: "Budget" }, { id: "pain", name: "Pain" }],
    );
    const [head, row] = csv.split(/\r?\n/);
    expect(head!.endsWith(",field: Budget,field: Budget (2),field: Pain")).toBe(true);
    expect(row!.endsWith(",25000,Yes,")).toBe(true);
  });
});
