import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** PATCH /api/files/[id] checks its body (2026-12-15): tags sent as text crashed the save; lists had no limit. */
const classifyFile = vi.fn();
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: async () => ({ userId: "u1", companyId: "co" }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/data/files", async (orig) => ({ ...(await orig<typeof import("@/lib/data/files")>()), classifyFile: (a: unknown) => classifyFile(a) }));
import { PATCH } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const DEPT = "22222222-2222-4222-8222-222222222222";
const patch = (body: unknown) =>
  PATCH(new NextRequest(`http://x/api/files/${ID}`, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  classifyFile.mockReset();
  classifyFile.mockResolvedValue({ id: ID });
});

describe("PATCH /api/files/[id] body", () => {
  it("passes the modal's shape through, with empty lists for what it leaves out", async () => {
    const res = await patch({ title: "Q4 plan", description: "Notes", departmentIds: [DEPT], tags: ["plan"], accessRole: "everyone" });
    expect(res.status).toBe(200);
    expect(classifyFile).toHaveBeenCalledWith(expect.objectContaining({ fileId: ID, departmentIds: [DEPT], taskIds: [], tags: ["plan"], title: "Q4 plan" }));
  });
  it("answers 400, not a crash, for tags sent as text or a list of the wrong kind", async () => {
    expect((await patch({ tags: "plan" })).status).toBe(400);
    expect((await patch({ departmentIds: ["not-an-id"] })).status).toBe(400);
    expect((await patch({ accessRole: "root" })).status).toBe(400);
    expect(classifyFile).not.toHaveBeenCalled();
  });
  it("refuses an oversized description or id list", async () => {
    expect((await patch({ description: "x".repeat(20_001) })).status).toBe(400);
    expect((await patch({ departmentIds: Array.from({ length: 51 }, () => DEPT) })).status).toBe(400);
  });
  it("a refused edit is a 403 that says who may change the file, and a failure stays a 500", async () => {
    classifyFile.mockResolvedValue("denied");
    const res = await patch({ title: "Q4 plan" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/uploaded it or an admin/);
    classifyFile.mockResolvedValue(null);
    expect((await patch({ title: "Q4 plan" })).status).toBe(500);
  });
});
