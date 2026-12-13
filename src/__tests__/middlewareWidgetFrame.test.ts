import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/** The C.A.R.E widget page carries its tenant's allowed sites as frame-ancestors (outside review 2026-12-14). */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "anon" }));
import { middleware } from "@/middleware";

const TOKEN = "0123456789abcdef0123456789abcdef";
const page = () => new NextRequest(`https://app.example/widget/care/${TOKEN}`);

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = "svc";
});
afterEach(() => vi.unstubAllGlobals());

describe("middleware — widget frame rule", () => {
  it("a tenant with allowed sites: frame-ancestors lists them; looked up by the embed token", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ allowed_origins: ["https://shop.example.com/"] }])));
    vi.stubGlobal("fetch", f);
    const res = await middleware(page());
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'self' https://shop.example.com");
    expect(String((f.mock.calls[0] as unknown[])[0])).toContain(`embed_token=eq.${TOKEN}`);
  });
  it("no list, or a failed lookup: no rule (today's behaviour), never an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([{ allowed_origins: null }]))));
    expect((await middleware(page())).headers.get("content-security-policy")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await middleware(page())).headers.get("content-security-policy")).toBeNull();
  });
});
