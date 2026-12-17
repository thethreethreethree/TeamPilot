import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({ rpc: { data: { id: "d1" } as unknown, error: null as unknown }, calls: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (_fn: string, args: unknown) => { st.calls.push(args); return st.rpc; },
  }),
}));

import { POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({ id: ID }) };
const req = (b: unknown) => new NextRequest("http://x", { method: "POST", body: JSON.stringify(b) });

beforeEach(() => { st.rpc = { data: { id: "d1" }, error: null }; st.calls = []; vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("POST topic decision decide", () => {
  it("records the chosen path through the database function", async () => {
    const res = await POST(req({ chosenPath: "hybrid", chosenNote: "mix both" }), ctx);
    expect(res.status).toBe(200);
    expect(st.calls[0]).toEqual({ p_topic_decision_id: ID, p_chosen_path: "hybrid", p_chosen_note: "mix both" });
  });

  it.each([
    ["Dialogue already decided", 409],
    ["Cannot decide before the System has responded", 400],
    ["Dialogue not found", 404],
    ["Not authenticated", 401],
  ])("the database's %s is said at %i", async (message, status) => {
    st.rpc = { data: null, error: { message } };
    expect((await POST(req({ chosenPath: "user" }), ctx)).status).toBe(status);
  });

  it("an unknown database failure is a plain 500 that does not leak the text", async () => {
    st.rpc = { data: null, error: { message: "relation x does not exist" } };
    const res = await POST(req({ chosenPath: "user" }), ctx);
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/relation/);
  });

  it("an unknown path is refused before the database is asked", async () => {
    expect((await POST(req({ chosenPath: "ai" }), ctx)).status).toBe(400);
    expect(st.calls).toEqual([]);
  });
});
