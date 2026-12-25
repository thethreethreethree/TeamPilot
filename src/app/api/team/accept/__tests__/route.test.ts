import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/team/accept — accepts a team invitation as the signed-in user, via the SECURITY DEFINER
 * accept_invitation() RPC (which enforces the email-binding: only the invited email may accept).
 * Previously untested at the route layer. Pins: the sign-in gate (401), the required code (400),
 * the RPC error surfaced as a 422 (the RPC raises human-readable messages like "already accepted"
 * or "this invitation was sent to <email>"), and the success shape ({ companyId }).
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));

import { createClient } from "@/lib/supabase/server";
import { POST } from "../route";

function fakeSb(o: { user?: { id: string } | null; rpcData?: unknown; rpcErr?: unknown; invite?: unknown }) {
  return {
    auth: { getUser: async () => ({ data: { user: o.user === undefined ? { id: "u1" } : o.user } }) },
    rpc: async () => ({ data: o.rpcData ?? null, error: o.rpcErr ?? null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: o.invite ?? null, error: null }) }) }) }),
  };
}
const mock = (sb: unknown) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(sb);
const req = (body: unknown) =>
  ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => vi.clearAllMocks());

describe("POST /api/team/accept", () => {
  it("401 when not signed in", async () => {
    mock(fakeSb({ user: null }));
    expect((await POST(req({ code: "INV123" }))).status).toBe(401);
  });

  it("400 when the invitation code is missing/blank", async () => {
    mock(fakeSb({}));
    expect((await POST(req({}))).status).toBe(400);
    expect((await POST(req({ code: "" }))).status).toBe(400);
  });

  it("422 surfacing the RPC's message (email-binding / already-accepted)", async () => {
    mock(
      fakeSb({
        rpcErr: { code: "P0001", message: "This invitation was sent to alice@work.com. Sign in with that email address to accept it." },
      })
    );
    const res = await POST(req({ code: "INV123" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/sent to alice@work\.com/i);
  });

  it("the keep-an-admin rule answers 409 with its message; any other database failure is a plain 500 (review 2026-12-14)", async () => {
    mock(fakeSb({ rpcErr: { code: "P0410", message: "A company with members must keep an active admin." } }));
    expect((await POST(req({ code: "INV123" }))).status).toBe(409);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mock(fakeSb({ rpcErr: { code: "40001", message: "could not serialize access due to concurrent update on team_invitations" } }));
    const res = await POST(req({ code: "INV123" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/team_invitations|serialize/);
    errSpy.mockRestore();
  });

  it("200 returning the joined companyId on success", async () => {
    mock(fakeSb({ rpcData: "co-1" }));
    const res = await POST(req({ code: "INV123", fullName: "Alice" }));
    expect(res.status).toBe(200);
    expect((await res.json()).companyId).toBe("co-1");
  });

  describe("pressed again after an answer that was lost (2026-12-24)", () => {
    const already = { code: "P0001", message: "Invitation already accepted" };
    it("accepted by this same person, and visible to them: a success with the company", async () => {
      mock(fakeSb({ rpcErr: already, invite: { company_id: "co-1", accepted_by: "u1" } }));
      const res = await POST(req({ code: "INV123" }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ companyId: "co-1", alreadyAccepted: true });
    });
    it("accepted by someone else: still refused", async () => {
      mock(fakeSb({ rpcErr: already, invite: { company_id: "co-1", accepted_by: "someone-else" } }));
      const res = await POST(req({ code: "INV123" }));
      expect(res.status).toBe(422);
      expect((await res.json()).error).toBe("Invitation already accepted");
    });
    it("not visible to them (not in that company): still refused", async () => {
      mock(fakeSb({ rpcErr: already, invite: null }));
      expect((await POST(req({ code: "INV123" }))).status).toBe(422);
    });
    it("another refusal never reads the invitation as a success", async () => {
      mock(fakeSb({ rpcErr: { code: "P0001", message: "Invitation expired" }, invite: { company_id: "co-1", accepted_by: "u1" } }));
      expect((await POST(req({ code: "INV123" }))).status).toBe(422);
    });
  });
});
