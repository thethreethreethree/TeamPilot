import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * VA upload preview. Pins: the time-off / roster conflicts reach the page, and a failed check says it
 * couldn't check (null) rather than "no conflicts" ([]).
 */
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/api/validate", () => ({ readBody: vi.fn(async () => ({})) }));
vi.mock("@/lib/schedule/vaUpload", () => ({
  VaUploadBody: {},
  extractVaOrError: vi.fn(async () => ({
    preview: {
      staff: ["Ana"],
      entries: [{ employeeName: "Ana", date: "2026-08-21", rawCode: "09:00-17:00", kind: "shift", times: { start: "09:00", end: "17:00" } }],
    },
    unparsedBlocks: [],
  })),
}));
vi.mock("@/lib/schedule/commitImport", () => ({ readImportChecks: vi.fn() }));

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { readImportChecks } from "@/lib/schedule/commitImport";
import { POST } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const req = () => ({ headers: new Headers() }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => {
  vi.clearAllMocks();
  asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "admin", isAdmin: true });
});

describe("POST /api/schedule/upload/va/preview", () => {
  it("returns the shifts a manual assign would flag", async () => {
    const conflicts = [{ staffName: "Ana", date: "2026-08-21", reason: "time_off" }];
    asMock(readImportChecks).mockResolvedValue({ willReplace: 2, conflicts });
    const j = await (await POST(req())).json();
    expect(readImportChecks).toHaveBeenCalledWith({}, "c1", expect.any(Array));
    expect(j.conflicts).toEqual(conflicts);
    expect(j.willReplace).toBe(2);
    expect(j.readyToCommit).toBe(true);
  });

  it("a failed check reports null, never an empty list", async () => {
    asMock(readImportChecks).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const j = await (await POST(req())).json();
    expect(j.conflicts).toBeNull();
    expect(j.willReplace).toBeNull();
  });
});
