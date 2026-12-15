import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/mcp with a body that is valid JSON but not a request object (`null`, a number, a string). Reading
 * `.method` off `null` threw before this, so the endpoint answered an unhandled 500 instead of a JSON-RPC error.
 */
const recordApiUsage = vi.fn(async () => {});
vi.mock("@/lib/api/publicApi", () => ({
  authenticateApiKey: vi.fn(async () => ({ companyId: "co1", keyId: "k1", createdBy: "u1" })),
  recordApiUsage: (...a: unknown[]) => recordApiUsage(...(a as [])),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/api/mcpTools", () => ({ MCP_TOOLS: [], runTool: vi.fn(), ToolError: class extends Error {} }));

import { POST } from "../route";

const post = (raw: string) => new Request("http://t/api/mcp", { method: "POST", body: raw, headers: { "Content-Type": "application/json" } });

beforeEach(() => recordApiUsage.mockClear());

describe("POST /api/mcp — a body that is not a request object", () => {
  for (const raw of ["null", "42", '"hello"', "true"]) {
    it(`${raw} answers a JSON-RPC Invalid Request, recorded as 400`, async () => {
      const res = await POST(post(raw));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } });
      expect(recordApiUsage).toHaveBeenCalledWith(expect.anything(), "/api/mcp", 400);
    });
  }

  it("a real request still answers", async () => {
    const res = await POST(post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })));
    expect(await res.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
  });
});
