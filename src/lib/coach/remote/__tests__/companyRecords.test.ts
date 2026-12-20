import { describe, it, expect } from "vitest";
import { accountsCsv, contactsCsv, dealContactsCsv, dealsCsv, parseRecordsAfter, recordsReadmeLines } from "../companyRecords";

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
});
