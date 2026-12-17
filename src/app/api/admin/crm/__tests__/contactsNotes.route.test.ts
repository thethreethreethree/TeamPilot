import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * Vendor CRM contacts and notes (review 2026-12-17). These write with the service client, so the vendor gate is the
 * only boundary: it must run before any read or write, a bad id is a 404, and a note is stamped with its author.
 */
vi.mock("@/lib/crm/vendorAuth", () => ({ requireVendorAdmin: vi.fn() }));
vi.mock("@/lib/crm/data", () => ({ addContact: vi.fn(), listContacts: vi.fn(), addNote: vi.fn(), listNotes: vi.fn(), deleteContact: vi.fn() }));

import { GET as contactsGET, POST as contactsPOST } from "@/app/api/admin/crm/accounts/[id]/contacts/route";
import { GET as notesGET, POST as notesPOST } from "@/app/api/admin/crm/accounts/[id]/notes/route";
import { DELETE as contactDELETE } from "@/app/api/admin/crm/contacts/[contactId]/route";
import { requireVendorAdmin } from "@/lib/crm/vendorAuth";
import * as data from "@/lib/crm/data";

const ID = "33333333-3333-4333-8333-333333333333";
const req = (body?: unknown) => new Request("http://x/api", body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const cctx = (contactId = ID) => ({ params: Promise.resolve({ contactId }) });
const anyCalled = () => Object.values(data).some((f) => vi.mocked(f).mock.calls.length > 0);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireVendorAdmin).mockResolvedValue({ userId: "v1" } as never);
});

describe("vendor CRM contacts and notes", () => {
  it("a non-vendor is refused on every handler before any data call", async () => {
    vi.mocked(requireVendorAdmin).mockResolvedValue(NextResponse.json({ error: "Forbidden." }, { status: 403 }) as never);
    const results = await Promise.all([
      contactsGET(req(), ctx()),
      contactsPOST(req({ fullName: "Ana" }), ctx()),
      notesGET(req(), ctx()),
      notesPOST(req({ body: "Called" }), ctx()),
      contactDELETE(req(), cctx()),
    ]);
    expect(results.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    expect(anyCalled()).toBe(false);
  });

  it("a bad id is a 404 with no data call", async () => {
    const results = await Promise.all([
      contactsGET(req(), ctx("x")),
      contactsPOST(req({ fullName: "Ana" }), ctx("x")),
      notesGET(req(), ctx("x")),
      notesPOST(req({ body: "Called" }), ctx("x")),
      contactDELETE(req(), cctx("x")),
    ]);
    expect(results.map((r) => r.status)).toEqual([404, 404, 404, 404, 404]);
    expect(anyCalled()).toBe(false);
  });

  it("an unknown field or a bad email is refused before writing", async () => {
    expect((await contactsPOST(req({ fullName: "Ana", accountId: "other" }), ctx())).status).toBe(400);
    expect((await contactsPOST(req({ fullName: "Ana", email: "nope" }), ctx())).status).toBe(400);
    expect((await notesPOST(req({ body: "x", authorUserId: "someone" }), ctx())).status).toBe(400);
    expect(anyCalled()).toBe(false);
  });

  it("adds a contact to the account in the path, and a note under the vendor's own id", async () => {
    vi.mocked(data.addContact).mockResolvedValue({ id: "c1" } as never);
    vi.mocked(data.addNote).mockResolvedValue({ id: "n1" } as never);
    expect((await contactsPOST(req({ fullName: "Ana", isPrimary: true }), ctx())).status).toBe(200);
    expect(data.addContact).toHaveBeenCalledWith(expect.objectContaining({ accountId: ID, fullName: "Ana", isPrimary: true, email: null }));
    expect((await notesPOST(req({ body: "Called" }), ctx())).status).toBe(200);
    expect(data.addNote).toHaveBeenCalledWith({ accountId: ID, authorUserId: "v1", body: "Called", pinned: undefined });
  });

  it("a failed write is a 500", async () => {
    vi.mocked(data.addContact).mockResolvedValue(null as never);
    vi.mocked(data.addNote).mockResolvedValue(null as never);
    vi.mocked(data.deleteContact).mockResolvedValue(false as never);
    expect((await contactsPOST(req({ fullName: "Ana" }), ctx())).status).toBe(500);
    expect((await notesPOST(req({ body: "Called" }), ctx())).status).toBe(500);
    expect((await contactDELETE(req(), cctx())).status).toBe(500);
  });
});
