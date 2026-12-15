import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/departments — create a department. Previously untested. Pins the ADMIN-ONLY gate (a
 * non-admin, or an unauthenticated caller, gets 403 and createDepartment is never called — org
 * structure is leadership-managed) and the 1-80 char name validation.
 */
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/data/departments", () => ({
  listDepartments: vi.fn(async () => []),
  createDepartment: vi.fn(async () => ({ id: "d1", name: "Sales" })),
  renameDepartment: vi.fn(),
  archiveDepartment: vi.fn(),
  unarchiveDepartment: vi.fn(),
}));

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { archiveDepartment, createDepartment, renameDepartment, unarchiveDepartment } from "@/lib/data/departments";
import { POST, PATCH } from "../route";

const setAuth = (a: unknown) =>
  (getCurrentAuthContext as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(a);
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => vi.clearAllMocks());

describe("POST /api/departments — admin gate + name validation", () => {
  it("403 for a non-admin caller (no create)", async () => {
    setAuth({ isAdmin: false, companyId: "co1" });
    const res = await POST(req({ name: "Sales" }));
    expect(res.status).toBe(403);
    expect(createDepartment).not.toHaveBeenCalled();
  });

  it("403 when unauthenticated (POST is admin-only)", async () => {
    setAuth(null);
    expect((await POST(req({ name: "Sales" }))).status).toBe(403);
    expect(createDepartment).not.toHaveBeenCalled();
  });

  it("400 when the name is empty or > 80 chars", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    expect((await POST(req({ name: "   " }))).status).toBe(400);
    expect((await POST(req({ name: "x".repeat(81) }))).status).toBe(400);
    expect(createDepartment).not.toHaveBeenCalled();
  });

  it("200 for an admin with a valid name — creates the department", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    const res = await POST(req({ name: "Sales", description: "The sales team" }));
    expect(res.status).toBe(200);
    expect((await res.json()).department).toMatchObject({ id: "d1" });
    expect(createDepartment).toHaveBeenCalledWith({ name: "Sales", description: "The sales team" });
  });
});

describe("PATCH /api/departments — rename validation (parity with create)", () => {
  const patchReq = (body: unknown) =>
    ({ json: async () => body }) as unknown as Parameters<typeof PATCH>[0];

  it("403 for a non-admin caller (no rename)", async () => {
    setAuth({ isAdmin: false, companyId: "co1" });
    expect((await PATCH(patchReq({ id: "11111111-1111-4111-8111-111111111111", name: "New" }))).status).toBe(403);
    expect(renameDepartment).not.toHaveBeenCalled();
  });

  it("400 when the rename name is > 80 chars — the fix: rename enforces the SAME 1-80 rule as create", async () => {
    // Detection test for the parity fix. Before it, the rename path checked only non-empty, so an 81-char
    // name (which create rejects) would pass straight to renameDepartment. Now it is rejected symmetrically.
    setAuth({ isAdmin: true, companyId: "co1" });
    const res = await PATCH(patchReq({ id: "11111111-1111-4111-8111-111111111111", name: "x".repeat(81) }));
    expect(res.status).toBe(400);
    expect(renameDepartment).not.toHaveBeenCalled();
  });

  it("400 when the rename name is empty", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    expect((await PATCH(patchReq({ id: "11111111-1111-4111-8111-111111111111", name: "   " }))).status).toBe(400);
    expect(renameDepartment).not.toHaveBeenCalled();
  });

  it("200 for an admin renaming to a valid name — passes the trimmed name through", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    (renameDepartment as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "d1", name: "Growth" });
    const res = await PATCH(patchReq({ id: "11111111-1111-4111-8111-111111111111", name: "  Growth  " }));
    expect(res.status).toBe(200);
    expect(renameDepartment).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "Growth", undefined);
  });
});

describe("PATCH /api/departments — archive and unarchive say when nothing changed", () => {
  const patchReq = (body: unknown) =>
    ({ json: async () => body }) as unknown as Parameters<typeof PATCH>[0];
  const D = "11111111-1111-4111-8111-111111111111";

  it("404 for an id that is not a department id (nothing is called)", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    const res = await PATCH(patchReq({ id: "not-an-id", action: "archive" }));
    expect(res.status).toBe(404);
    expect(archiveDepartment).not.toHaveBeenCalled();
  });

  it("404 with a reason when archive touched no row, instead of 200", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    (archiveDepartment as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    const res = await PATCH(patchReq({ id: D, action: "archive" }));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/not found, or you can't change it/);
  });

  it("404 with a reason when unarchive touched no row", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    (unarchiveDepartment as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    expect((await PATCH(patchReq({ id: D, action: "unarchive" }))).status).toBe(404);
  });

  it("200 when archive changed the row", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    (archiveDepartment as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(true);
    const res = await PATCH(patchReq({ id: D, action: "archive" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("a body of null is a 400, never an unhandled 500", () => {
  it("POST and PATCH answer Invalid JSON", async () => {
    setAuth({ isAdmin: true, companyId: "co1" });
    const nullReq = { json: async () => null } as unknown as Parameters<typeof POST>[0];
    expect((await POST(nullReq)).status).toBe(400);
    expect((await PATCH(nullReq)).status).toBe(400);
  });
});
