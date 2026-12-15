import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** GET /api/files/[id]: a failed read is a 500, not "Not found." (review 2026-12-14); a missing file stays 404. */

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => ({ userId: "u1", companyId: "c1" })) }));
vi.mock("@/lib/storage/assets", () => ({ signAssetUrl: vi.fn(async () => "https://signed") }));
vi.mock("@/lib/data/assetEvents", () => ({ emitAssetEvent: vi.fn(async () => {}) }));
const getFile = vi.fn();
vi.mock("@/lib/data/files", () => ({ getFile: (id: string) => getFile(id), classifyFile: vi.fn(), deprecateFile: vi.fn() }));

import { GET } from "../route";

const call = () => GET(new NextRequest("http://localhost/api/files/bd19836d-db62-411c-85ab-251ccaca5645"), { params: Promise.resolve({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }) });

beforeEach(() => vi.clearAllMocks());

describe("GET /api/files/[id]", () => {
  it("read fails: 500 with a retry message", async () => {
    getFile.mockRejectedValue(new Error("[getFile] read failed: boom"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Couldn't load this file/);
    err.mockRestore();
  });
  it("missing or not yours: 404", async () => {
    getFile.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });
});
