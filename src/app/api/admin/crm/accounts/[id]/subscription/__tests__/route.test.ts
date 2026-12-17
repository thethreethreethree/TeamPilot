import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const gate = vi.fn();
vi.mock("@/lib/crm/vendorAuth", () => ({ requireVendorAdmin: () => gate() }));
const fetchActiveSubscription = vi.fn();
const updateSubscription = vi.fn();
const generateInvoiceStub = vi.fn();
const activateAccountGuidance = vi.fn();
vi.mock("@/lib/crm/data", () => ({
  fetchActiveSubscription: (...a: unknown[]) => fetchActiveSubscription(...a),
  updateSubscription: (...a: unknown[]) => updateSubscription(...a),
  generateInvoiceStub: (...a: unknown[]) => generateInvoiceStub(...a),
  activateAccountGuidance: (...a: unknown[]) => activateAccountGuidance(...a),
}));

import { PATCH, POST } from "../route";

const AID = "11111111-1111-4111-8111-111111111111";
const ctx = (id = AID) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body: unknown) =>
  new NextRequest(`http://x/api/admin/crm/accounts/${AID}/subscription`, { method, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  gate.mockResolvedValue({ userId: "u1" });
  fetchActiveSubscription.mockResolvedValue({ id: "sub1" });
  updateSubscription.mockResolvedValue({ id: "sub1", status: "active" });
  generateInvoiceStub.mockResolvedValue({ id: "inv1" });
  activateAccountGuidance.mockResolvedValue(true);
});

describe("PATCH subscription", () => {
  it("a caller who is not a vendor admin gets the gate's answer and nothing is changed", async () => {
    gate.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    const res = await PATCH(req("PATCH", { status: "active" }), ctx());
    expect(res.status).toBe(403);
    expect(updateSubscription).not.toHaveBeenCalled();
  });

  it("an account with no subscription is a 404, not an update", async () => {
    fetchActiveSubscription.mockResolvedValue(null);
    const res = await PATCH(req("PATCH", { plan: "pilot" }), ctx());
    expect(res.status).toBe(404);
    expect(updateSubscription).not.toHaveBeenCalled();
  });

  it("setting active opens AI guidance and says whether it did", async () => {
    activateAccountGuidance.mockResolvedValue(false);
    const res = await PATCH(req("PATCH", { status: "active" }), ctx());
    expect(res.status).toBe(200);
    expect(activateAccountGuidance).toHaveBeenCalledWith(AID);
    expect((await res.json()).aiGuidanceOpened).toBe(false);
  });

  it("another status leaves AI guidance alone", async () => {
    const res = await PATCH(req("PATCH", { status: "paused" }), ctx());
    expect(res.status).toBe(200);
    expect(activateAccountGuidance).not.toHaveBeenCalled();
    expect((await res.json()).aiGuidanceOpened).toBeNull();
  });

  it("an unknown field or a non-uuid account is refused", async () => {
    expect((await PATCH(req("PATCH", { price: 1 }), ctx())).status).toBe(400);
    expect((await PATCH(req("PATCH", { plan: "pilot" }), ctx("nope"))).status).toBe(404);
  });
});

describe("POST invoice stub", () => {
  const ok = { amountCents: 5000, periodStart: "2026-12-01T00:00:00Z", periodEnd: "2027-01-01T00:00:00Z" };

  it("stores a stub for a forward period", async () => {
    const res = await POST(req("POST", ok), ctx());
    expect(res.status).toBe(200);
    expect(generateInvoiceStub).toHaveBeenCalledWith(expect.objectContaining({ accountId: AID, subscriptionId: "sub1", amountCents: 5000 }));
  });

  it("a period that ends before (or when) it starts is refused and nothing is stored", async () => {
    for (const periodEnd of ["2026-11-01T00:00:00Z", ok.periodStart]) {
      const res = await POST(req("POST", { ...ok, periodEnd }), ctx());
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/end after it starts/);
    }
    expect(generateInvoiceStub).not.toHaveBeenCalled();
  });

  it("a caller who is not a vendor admin stores nothing", async () => {
    gate.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await POST(req("POST", ok), ctx())).status).toBe(403);
    expect(generateInvoiceStub).not.toHaveBeenCalled();
  });
});
