import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/files/[id]/access — the specific-people access whitelist for a file. Previously untested.
 * The security boundary pinned here: GET (list grants) is uploader-OR-company-admin only — a same-company
 * non-uploader non-admin must be refused (403), because seeing who a file is shared with is itself sensitive.
 * Also covers 401, 404 (file gone), the generic-500-no-leak (CWE-209), and POST/DELETE's 401 + missing-arg 400.
 * rateLimit is mocked to a no-op so these isolate authorization, not throttling.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET, POST, DELETE } from "../route";

const setAuth = (v: unknown) =>
  (getCurrentAuthContext as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(v);

/** admin client for GET: files.maybeSingle → the file row; file_access_grants.select().eq() → grants. */
const setAdmin = (file: unknown, grants: { data: unknown; error?: unknown } = { data: [] }) =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: (t: string) =>
      t === "files"
        ? { select: () => ({ eq: () => ({ is: () => ({ maybeSingle: async () => ({ data: file }) }) }) }) }
        : { select: () => ({ eq: async () => grants }) },
  });

const ctx = (params: { id: string }) => ({ params: Promise.resolve(params) });
const getReq = () => ({}) as unknown as Parameters<typeof GET>[0];

beforeEach(() => vi.clearAllMocks());

describe("GET /api/files/[id]/access — list-grants gate", () => {
  it("401 unauthenticated", async () => {
    setAuth(null);
    setAdmin(null);
    expect((await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(401);
  });

  it("404 when the file is gone/deprecated", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    setAdmin(null);
    expect((await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(404);
  });

  it("403 for a same-company NON-uploader NON-admin (sharing list is sensitive)", async () => {
    setAuth({ userId: "u2", companyId: "co1", isAdmin: false });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    expect((await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(403);
  });

  it("200 for the uploader", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    setAdmin({ uploader_id: "u1", company_id: "co1" }, { data: [{ profile_id: "u3" }] });
    const res = await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }));
    expect(res.status).toBe(200);
    expect((await res.json()).grants).toEqual([{ profile_id: "u3" }]);
  });

  it("200 for a company admin (same company)", async () => {
    setAuth({ userId: "boss", companyId: "co1", isAdmin: true });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    expect((await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(200);
  });

  it("404 for a malformed id, before the database is asked (not a 500 from invalid uuid syntax)", async () => {
    setAuth({ userId: "boss", companyId: "co1", isAdmin: true });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    expect((await GET(getReq(), ctx({ id: "abc" }))).status).toBe(404);
  });

  it("403 for an admin of a DIFFERENT company (tenant boundary)", async () => {
    setAuth({ userId: "boss", companyId: "coOTHER", isAdmin: true });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    expect((await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(403);
  });

  it("500 without leaking the raw DB error (CWE-209)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    setAdmin(
      { uploader_id: "u1", company_id: "co1" },
      { data: null, error: { message: "internal pg detail: grants rls" } }
    );
    const res = await GET(getReq(), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("internal pg detail");
  });
});

describe("POST/DELETE /api/files/[id]/access — basic guards", () => {
  const postReq = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
  const delReq = (profileId: string | null) =>
    ({ nextUrl: { searchParams: { get: () => profileId } } }) as unknown as Parameters<typeof DELETE>[0];

  it("POST 401 unauthenticated", async () => {
    setAuth(null);
    expect((await POST(postReq({ profileId: "u3" }), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(401);
  });

  it("POST 400 when profileId is missing", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    expect((await POST(postReq({}), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(400);
  });

  const P3 = "33333333-3333-4333-8333-333333333333";
  /** profiles: the teammate row, or none; grants: the upsert's answer. */
  const setDb = (o: { teammate?: boolean; upsertError?: unknown }) => {
    const upsert = vi.fn(async () => ({ error: o.upsertError ?? null }));
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: (t: string) =>
        t === "profiles"
          ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: o.teammate === false ? null : { id: P3 }, error: null }) }) }) }) }
          : { upsert },
    });
    return upsert;
  };

  it("POST 200 grants access (RLS-scoped write), and a repeat grant is not an error", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    const upsert = setDb({});
    expect((await POST(postReq({ profileId: P3 }), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(200);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ profile_id: P3 }), expect.objectContaining({ ignoreDuplicates: true }));
  });

  it("POST 400 for a malformed id or someone outside the company, without writing (2026-12-15)", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    let upsert = setDb({});
    expect((await POST(postReq({ profileId: "u3" }), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(400);
    upsert = setDb({ teammate: false });
    expect((await POST(postReq({ profileId: P3 }), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("POST 403, not 500, when the caller may not share this file", async () => {
    setAuth({ userId: "u2", companyId: "co1", isAdmin: false });
    setDb({ upsertError: { code: "42501", message: "new row violates row-level security policy" } });
    expect((await POST(postReq({ profileId: P3 }), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(403);
  });

  it("DELETE 400 when profileId is missing", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    expect((await DELETE(delReq(null), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(400);
  });

  const del = () => {
    const fn = vi.fn(() => ({ eq: () => ({ eq: async () => ({ error: null }) }) }));
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ from: () => ({ delete: fn }) });
    return fn;
  };

  it("DELETE 200 revokes access for the uploader", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    const fn = del();
    expect((await DELETE(delReq(P3), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(200);
    expect(fn).toHaveBeenCalled();
  });

  it("DELETE 403, not a silent ok, for someone who may not change sharing (2026-12-15)", async () => {
    setAuth({ userId: "u2", companyId: "co1", isAdmin: false });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    const fn = del();
    expect((await DELETE(delReq(P3), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(403);
    expect(fn).not.toHaveBeenCalled();
  });

  it("DELETE 400 for a malformed person id, without asking the database", async () => {
    setAuth({ userId: "u1", companyId: "co1", isAdmin: false });
    setAdmin({ uploader_id: "u1", company_id: "co1" });
    const fn = del();
    expect((await DELETE(delReq("u3"), ctx({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }))).status).toBe(400);
    expect(fn).not.toHaveBeenCalled();
  });
});
