import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /api/coach/remote/documents and /{id}/revise (Phase 22b, F13.11): auth, input checks, the library's verdicts passed through. */
const ctx = { value: { companyId: "co", userId: "u" } as { companyId: string; userId: string } | null };
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: async () => ctx.value }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ caller: true }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
const lib = { listDocuments: vi.fn(), saveDocument: vi.fn(), reviseDocument: vi.fn() };
vi.mock("@/lib/coach/remote/coachDocuments", () => ({
  listDocuments: (...a: unknown[]) => lib.listDocuments(...a),
  saveDocument: (a: unknown) => lib.saveDocument(a),
  reviseDocument: (a: unknown) => lib.reviseDocument(a),
}));
import { GET, POST } from "../route";
import { POST as REVISE } from "../[id]/revise/route";

const S1 = "11111111-1111-4111-8111-111111111111";
const D1 = "dddddddd-1111-4111-8111-111111111111";
const req = (body?: unknown) => new NextRequest("http://x/api/coach/remote/documents", body === undefined ? undefined : { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
beforeEach(() => {
  ctx.value = { companyId: "co", userId: "u" };
  Object.values(lib).forEach((f) => f.mockReset());
});

describe("documents routes", () => {
  it("signed out: 401 on every route, nothing called", async () => {
    ctx.value = null;
    expect((await GET(req())).status).toBe(401);
    expect((await POST(req({}))).status).toBe(401);
    expect((await REVISE(req({ instruction: "shorter" }), { params: Promise.resolve({ id: D1 }) })).status).toBe(401);
    expect(lib.listDocuments).not.toHaveBeenCalled();
    expect(lib.saveDocument).not.toHaveBeenCalled();
    expect(lib.reviseDocument).not.toHaveBeenCalled();
  });
  it("GET lists the caller's own; a failed read is a 500, never an empty list", async () => {
    lib.listDocuments.mockResolvedValueOnce({ available: true, documents: [] });
    const ok = await GET(req());
    expect(ok.status).toBe(200);
    expect(lib.listDocuments).toHaveBeenCalledWith("co", "u");
    lib.listDocuments.mockResolvedValueOnce({ available: false });
    expect((await GET(req())).status).toBe(500);
  });
  it("POST saves with the caller's client; a malformed call id is a 400 before the library runs", async () => {
    lib.saveDocument.mockResolvedValue({ ok: true, id: "d9" });
    const res = await POST(req({ title: "T", sessionIds: [S1], content: "x", citations: [] }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "d9" });
    expect(lib.saveDocument.mock.calls[0]![0]).toMatchObject({ db: { caller: true }, companyId: "co", userId: "u", sessionIds: [S1] });
    expect((await POST(req({ title: "T", sessionIds: [S1, "not-a-call"], content: "x" }))).status).toBe(400);
    expect((await POST(req("{bad"))).status).toBe(400);
    expect(lib.saveDocument).toHaveBeenCalledTimes(1);
  });
  it("POST passes the library's refusal through (status and words)", async () => {
    lib.saveDocument.mockResolvedValue({ ok: false, status: 404, error: "One of these calls isn't available to you." });
    const res = await POST(req({ title: "T", sessionIds: [S1], content: "x" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "One of these calls isn't available to you." });
  });
  it("revise: a bad id is a 400; a new version and 'AI off' come back as such", async () => {
    expect((await REVISE(req({ instruction: "shorter" }), { params: Promise.resolve({ id: "x" }) })).status).toBe(400);
    lib.reviseDocument.mockResolvedValueOnce({ ok: true, suppressed: false, version: { version: 2 } });
    expect(await (await REVISE(req({ instruction: "shorter" }), { params: Promise.resolve({ id: D1 }) })).json()).toEqual({ version: { version: 2 } });
    expect(lib.reviseDocument.mock.calls[0]![0]).toMatchObject({ documentId: D1, instruction: "shorter", userId: "u" });
    lib.reviseDocument.mockResolvedValueOnce({ ok: true, suppressed: true });
    expect(await (await REVISE(req({ instruction: "shorter" }), { params: Promise.resolve({ id: D1 }) })).json()).toEqual({ suppressed: true });
    lib.reviseDocument.mockResolvedValueOnce({ ok: false, status: 409, error: "reload" });
    expect((await REVISE(req({ instruction: "shorter" }), { params: Promise.resolve({ id: D1 }) })).status).toBe(409);
  });
});
