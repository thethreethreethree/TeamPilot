import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";

/** POST /api/eloguard/refresh — the shared refresh mechanism under Eloguard's own path (docs 10, 2026-12-15). */
vi.mock("@/lib/api/extensionRefresh", () => ({
  refreshExtensionSession: vi.fn(async (t: string) =>
    t === "good" ? { ok: true, accessToken: "new-a", refreshToken: "new-r" } : { ok: false, status: 401, error: "Session expired. Sign in again." },
  ),
}));
import { POST } from "../route";
const req = (body: unknown) => new NextRequest("http://x/api/eloguard/refresh", { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.1.1.1" }, body: JSON.stringify(body) });

describe("Eloguard refresh", () => {
  it("a valid refresh token gets a new pair; an invalid one is 401", async () => {
    expect(await (await POST(req({ refresh_token: "good" }))).json()).toEqual({ access_token: "new-a", refresh_token: "new-r" });
    const bad = await POST(req({ refresh_token: "bad" }));
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: "Session expired. Sign in again." });
  });
  it("an extra field or no token is 400", async () => {
    expect((await POST(req({ refresh_token: "good", x: 1 }))).status).toBe(400);
    expect((await POST(req({}))).status).toBe(400);
  });
});
