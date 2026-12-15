import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/files (signed-URL JSON branch): the storagePath must be one /api/files/upload-url mints, and one no file
 * record already holds (outside review 2026-12-14). A colleague's recording path is refused — and never deleted.
 */
const st = vi.hoisted(() => ({ taken: false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => ({ userId: "u1", companyId: "co1", role: "Member" })) }));
vi.mock("@/lib/data/files", () => ({ CASUAL_DAILY_CAP: 10, countPurposelessUploadsToday: vi.fn(async () => 0), createFileRecord: vi.fn(), classifyFile: vi.fn(), listFiles: vi.fn() }));
vi.mock("@/lib/data/assetEvents", () => ({ emitAssetEvent: vi.fn() }));
vi.mock("@/lib/files/autoRoute", () => ({ autoRouteFile: vi.fn(async () => ({ departmentIds: [], taskIds: [], tags: [], title: null, description: null, ruleTrace: [] })) }));
vi.mock("@/lib/storage/assets", async (orig) => ({
  ...(await orig<typeof import("@/lib/storage/assets")>()),
  getAssetObjectInfo: vi.fn(async () => ({ sizeBytes: 10, contentType: "audio/webm" })),
  deleteAssetBytes: vi.fn(async () => undefined),
  uploadAssetBytes: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.limit = async () => ({ data: st.taken ? [{ id: "f-other" }] : [], error: null });
      return q;
    },
  }),
}));

import { POST } from "../route";
import { deleteAssetBytes, getAssetObjectInfo } from "@/lib/storage/assets";

const post = (body: unknown) =>
  new Request("http://x/api/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;

beforeEach(() => {
  st.taken = false;
  vi.mocked(deleteAssetBytes).mockClear();
  vi.mocked(getAssetObjectInfo).mockClear();
});

describe("POST /api/files — storagePath binding", () => {
  it("a colleague's call recording path is refused, never read and never deleted", async () => {
    const res = await POST(post({ storagePath: "co1/0b1d6f3a-1111-4222-8333-944455556666/recording.webm", mimeType: "application/x-sh", originalFilename: "x.sh" }));
    expect(res.status).toBe(403);
    expect(deleteAssetBytes).not.toHaveBeenCalled();
    expect(getAssetObjectInfo).not.toHaveBeenCalled();
  });
  it("a minted-shape path another file already holds is refused, and not deleted", async () => {
    st.taken = true;
    const res = await POST(post({ storagePath: "co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.mp3", mimeType: "application/x-sh", originalFilename: "x.sh" }));
    expect(res.status).toBe(403);
    expect(deleteAssetBytes).not.toHaveBeenCalled();
  });
  it("a fresh minted path goes on to validation (a blocked type is then cleaned up — it was the caller's own upload)", async () => {
    const res = await POST(post({ storagePath: "co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.sh", mimeType: "application/x-sh", originalFilename: "x.sh" }));
    expect(res.status).toBe(400);
    expect(deleteAssetBytes).toHaveBeenCalledWith("co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.sh");
  });
});

describe("POST /api/files — the fields are checked before a record is made (2026-12-15)", () => {
  const PATH = "co1/2026/12/5f0c2a1e-8b3d-4c7a-9e21-0a1b2c3d4e5f.mp3";
  const base = { storagePath: PATH, mimeType: "audio/mpeg", originalFilename: "call.mp3", linked_task_id: "t1" };
  it("an unknown access setting is a 400, and the uploaded object is cleaned up", async () => {
    const res = await POST(post({ ...base, access_role: "root" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("That isn't an access setting.");
    expect(deleteAssetBytes).toHaveBeenCalledWith(PATH);
  });
  it("an oversized description or a bad department id is a 400", async () => {
    expect((await POST(post({ ...base, description: "x".repeat(20_001) }))).status).toBe(400);
    expect((await POST(post({ ...base, department_ids: ["not-an-id"] }))).status).toBe(400);
  });
});

