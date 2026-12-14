import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
const createInvitation = vi.fn();
vi.mock("@/lib/team/createInvitation", () => ({ createInvitation: (...a: unknown[]) => createInvitation(...a) }));
const findByEmail = vi.fn();
const upsert = vi.fn();
const tpSingle = vi.fn();
const profileLookup = vi.fn().mockResolvedValue({ data: null }); // existing user's current profile (role, company_id)
const createUser = vi.fn();
// Members of the person's CURRENT company (the solo-company rule, 2026-09-29). Awaited off the same chain.
const memberCount = vi.fn().mockResolvedValue({ count: 1, error: null });
vi.mock("@/lib/supabase/admin", () => {
  // One chainable stub serving both selects: profile lookup (.eq().maybeSingle()) and team-password
  // lookup (.eq().eq().is().single()).
  const chain: Record<string, unknown> = {};
  chain.eq = () => chain;
  chain.is = () => chain;
  chain.maybeSingle = () => profileLookup();
  chain.single = () => tpSingle();
  chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => memberCount().then(res, rej);
  return {
    findAuthUserByEmail: (e: string) => findByEmail(e),
    createAdminClient: () => ({
      from: () => ({ upsert: (v: unknown) => upsert(v), select: () => chain }),
      auth: { admin: { createUser: (a: unknown) => createUser(a), deleteUser: async () => ({}) } },
    }),
  };
});

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { POST } from "../route";
const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const req = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as unknown as Parameters<typeof POST>[0];
const admin = { userId: "u1", companyId: "c1", role: "admin", isAdmin: true };

beforeEach(() => vi.clearAllMocks());

describe("POST /api/team/add-member", () => {
  it("401 unauth, 403 non-admin", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(null);
    expect((await POST(req({ mode: "existing", email: "a@b.com" }))).status).toBe(401);
    asMock(getCurrentAuthContext).mockResolvedValue({ ...admin, isAdmin: false });
    expect((await POST(req({ mode: "existing", email: "a@b.com" }))).status).toBe(403);
  });
  it("existing mode: unknown email → 404 (guide to add as new)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue(null);
    expect((await POST(req({ mode: "existing", email: "nobody@x.com" }))).status).toBe(404);
  });
  it("existing mode: an account with no team is INVITED, never attached directly (review 2026-12-14)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    profileLookup.mockResolvedValue({ data: { role: null, company_id: null } });
    createInvitation.mockResolvedValue({ ok: true, invitationId: "inv1", code: "CODE" });
    const res = await POST(req({ mode: "existing", email: "a@b.com", salesCoachRole: "staff" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expect.objectContaining({ mode: "invited", code: "CODE" }));
    expect(upsert).not.toHaveBeenCalled();
    expect(createInvitation).toHaveBeenCalledWith(expect.objectContaining({ companyId: "c1", userId: "u1" }), "a@b.com", "Member", { knownAccountIds: ["u9"] });
  });
  it("existing mode: a removed member of THIS company is re-attached directly as Member", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    profileLookup.mockResolvedValue({ data: { role: "Member", company_id: "c1" }, error: null });
    upsert.mockResolvedValue({ error: null });
    const res = await POST(req({ mode: "existing", email: "a@b.com", salesCoachRole: "staff" }));
    expect(res.status).toBe(200);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ id: "u9", company_id: "c1", role: "Member", sales_coach_role: "staff", status: "active" }));
    expect(createInvitation).not.toHaveBeenCalled();
  });
  it("existing mode: NEVER demotes — an existing admin of this company keeps their role (no role in the patch)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    profileLookup.mockResolvedValue({ data: { role: "admin", company_id: "c1" } }); // already an admin here
    upsert.mockResolvedValue({ error: null });
    await POST(req({ mode: "existing", email: "a@b.com", salesCoachRole: null }));
    const patch = upsert.mock.calls[0]![0] as Record<string, unknown>;
    expect(patch.role).toBeUndefined(); // role omitted → left unchanged (no demotion)
    expect(patch.company_id).toBe("c1");
  });
  it("existing mode: re-adding a REMOVED former admin brings them back as a Member, not admin (review 2026-12-14)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    profileLookup.mockResolvedValue({ data: { role: "CEO", company_id: "c1", status: "removed" }, error: null });
    upsert.mockResolvedValue({ error: null });
    await POST(req({ mode: "existing", email: "a@b.com", salesCoachRole: null }));
    expect((upsert.mock.calls[0]![0] as Record<string, unknown>).role).toBe("Member");
  });
  it("existing mode: the admin adding their OWN email is not demoted", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin); // userId u1
    findByEmail.mockResolvedValue({ id: "u1", email: "self@b.com" }); // same id as caller
    profileLookup.mockResolvedValue({ data: { role: "admin", company_id: "c1" } });
    upsert.mockResolvedValue({ error: null });
    await POST(req({ mode: "existing", email: "self@b.com", salesCoachRole: null }));
    expect((upsert.mock.calls[0]![0] as Record<string, unknown>).role).toBeUndefined();
  });
  // Founder ruling 2026-09-25. Anyone who signs up is admin of their own new company, so without this a stranger
  // could move a customer's user — their CEO included, demoted to Member — into the stranger's company by email.
  it("existing mode: a person in ANOTHER company is refused, and nothing is written", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin); // company c1
    findByEmail.mockResolvedValue({ id: "ceo-of-c2", email: "ceo@customer.com" });
    profileLookup.mockResolvedValue({ data: { role: "CEO", company_id: "c2" }, error: null });
    memberCount.mockResolvedValue({ count: 3, error: null }); // a REAL team: the CEO plus two others
    upsert.mockResolvedValue({ error: null });
    const res = await POST(req({ mode: "existing", email: "ceo@customer.com", salesCoachRole: null }));
    expect(res.status).toBe(409);
    expect(upsert).not.toHaveBeenCalled();
    // The other company is not named — a stranger must not learn where someone works.
    expect(JSON.stringify(await res.json())).not.toContain("c2");
  });
  it("existing mode: an unreadable profile fails CLOSED — not read as 'no company'", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    profileLookup.mockResolvedValue({ data: null, error: { message: "connection reset" } });
    const res = await POST(req({ mode: "existing", email: "a@b.com", salesCoachRole: null }));
    expect(res.status).toBe(500);
    expect(upsert).not.toHaveBeenCalled();
    expect(JSON.stringify(await res.json())).not.toContain("connection reset"); // CWE-209
  });
  // Founder ruling 2026-09-29: the onboarding guide has every rep make a company of ONE in the questionnaire,
  // then asks the manager to add them. That solo company is the only kind a manager may move someone out of.
  it("existing mode: a rep alone in the company the questionnaire made is INVITED, not moved — a direct move let any admin take over any solo account (review 2026-12-14)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin); // company c1
    findByEmail.mockResolvedValue({ id: "new-rep", email: "rep@x.com" });
    profileLookup.mockResolvedValue({ data: { role: "admin", company_id: "solo-co" }, error: null });
    memberCount.mockResolvedValue({ count: 1, error: null });
    createInvitation.mockResolvedValue({ ok: true, invitationId: "inv1", code: "CODE" });
    const res = await POST(req({ mode: "existing", email: "rep@x.com", salesCoachRole: "staff" }));
    expect(res.status).toBe(200);
    expect((await res.json()).mode).toBe("invited");
    expect(upsert).not.toHaveBeenCalled();
  });
  it("existing mode: an invitation that cannot be created passes its status through and writes nothing", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "new-rep", email: "rep@x.com" });
    profileLookup.mockResolvedValue({ data: { role: "admin", company_id: "solo-co" }, error: null });
    memberCount.mockResolvedValue({ count: 1, error: null });
    createInvitation.mockResolvedValue({ ok: false, error: "A pending invitation already exists for this email.", status: 409 });
    const res = await POST(req({ mode: "existing", email: "rep@x.com", salesCoachRole: null }));
    expect(res.status).toBe(409);
    expect(upsert).not.toHaveBeenCalled();
  });
  it("existing mode: a member count that cannot be read fails CLOSED — not read as 'solo'", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    profileLookup.mockResolvedValue({ data: { role: "admin", company_id: "other-co" }, error: null });
    memberCount.mockResolvedValue({ count: null, error: { message: "timeout" } });
    const res = await POST(req({ mode: "existing", email: "a@b.com", salesCoachRole: null }));
    expect(res.status).toBe(500);
    expect(upsert).not.toHaveBeenCalled();
  });
  it("new mode: email already has an account → 409", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue({ id: "u9", email: "a@b.com" });
    expect((await POST(req({ mode: "new", email: "a@b.com", teamPasswordId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d" }))).status).toBe(409);
  });
  it("new mode: creates user with the team password + sets must_change_password", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue(null);
    tpSingle.mockResolvedValue({ data: { secret: "Team@2026" }, error: null });
    createUser.mockResolvedValue({ data: { user: { id: "u10" } }, error: null });
    upsert.mockResolvedValue({ error: null });
    const res = await POST(req({ mode: "new", email: "new@x.com", teamPasswordId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d", salesCoachRole: null }));
    expect(res.status).toBe(200);
    expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ email: "new@x.com", password: "Team@2026", email_confirm: true }));
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ id: "u10", company_id: "c1", must_change_password: true }));
  });
  it("new mode: a team password READ failure is a 500, not 'pick a valid team password' (review 2026-12-14)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue(null);
    tpSingle.mockResolvedValue({ data: null, error: { code: "08006", message: "connection failure" } });
    const res = await POST(req({ mode: "new", email: "new@x.com", teamPasswordId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(500);
    expect(createUser).not.toHaveBeenCalled();
  });
  it("new mode: no such live team password (PGRST116) is still a 400", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(admin);
    findByEmail.mockResolvedValue(null);
    tpSingle.mockResolvedValue({ data: null, error: { code: "PGRST116", message: "no rows" } });
    const res = await POST(req({ mode: "new", email: "new@x.com", teamPasswordId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(400);
  });
});
