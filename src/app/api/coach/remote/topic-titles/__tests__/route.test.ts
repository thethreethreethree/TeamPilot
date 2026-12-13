import { describe, it, expect, vi, beforeEach } from "vitest";

/** POST /api/coach/remote/topic-titles (0484, C-CI-56). Pinned: appended as the caller, label lower-cased; the policy's refusal is a 403. */
const st = vi.hoisted(() => ({ rows: [] as unknown[], err: null as unknown }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: () => ({ insert: async (r: unknown) => (st.rows.push(r), { error: st.err }) }) }) }));
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }));
beforeEach(() => {
  st.rows = [];
  st.err = null;
});

describe("topic titles", () => {
  it("a title is appended for the label, as the caller; null returns it to the AI's", async () => {
    expect((await post({ aiLabel: " Pricing ", title: " Commercials " })).status).toBe(200);
    expect((await post({ aiLabel: "Pricing", title: null })).status).toBe(200);
    expect(st.rows).toEqual([{ company_id: "co1", ai_label: "pricing", title: "Commercials", created_by: "m1" }, { company_id: "co1", ai_label: "pricing", title: null, created_by: "m1" }]);
  });
  it("a rep is refused by the policy (403); an empty label is a 400", async () => {
    st.err = { code: "42501", message: "rls" };
    expect((await post({ aiLabel: "Pricing", title: "X" })).status).toBe(403);
    expect((await post({ aiLabel: "", title: "X" })).status).toBe(400);
  });
});
