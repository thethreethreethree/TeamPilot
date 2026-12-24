import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * PATCH /api/settings — company settings write. Previously untested. Pins the injection defense (a strict zod
 * schema + an ALLOWED_FIELDS allowlist — unknown fields like company_id can't be smuggled in), the auth gate,
 * the empty-patch 400, the provider enum, and the generic-500-no-leak (CWE-209). readBody + the schema are the
 * real implementations; only the company lookup + supabase client are faked.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(), getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { GET, PATCH } from "../route";

const setCompany = (v: string | null, isAdmin = true) =>
  (getCurrentAuthContext as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
    v ? { userId: "u1", companyId: v, role: isAdmin ? "CEO" : "member", isAdmin } : null,
  );

const captured: { patch?: Record<string, unknown>; select?: string } = {};
const setDb = (updateError: unknown = null, rows: unknown[] = [{ id: "co1" }]) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    from: () => ({
      update: (patch: Record<string, unknown>) => {
        captured.patch = patch;
        return {
          eq: () => ({
            select: async (cols: string) => {
              captured.select = cols;
              return { data: updateError ? null : rows, error: updateError };
            },
          }),
        };
      },
    }),
  });

const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof PATCH>[0];

beforeEach(() => {
  vi.clearAllMocks();
  captured.patch = undefined;
  captured.select = undefined;
});

describe("PATCH /api/settings", () => {
  it("401 when there's no authenticated company", async () => {
    setCompany(null);
    setDb();
    expect((await PATCH(req({ name: "Acme" }))).status).toBe(401);
  });

  it("403 for a member who is not leadership — the company row is never written", async () => {
    setCompany("co1", false);
    setDb();
    const res = await PATCH(req({ name: "Renamed", llm_provider_preference: "anthropic" }));
    expect(res.status).toBe(403);
    expect(captured.patch).toBeUndefined();
  });

  it("400 rejects an unknown field (strict schema — no company_id smuggling)", async () => {
    setCompany("co1");
    setDb();
    const res = await PATCH(req({ name: "Acme", company_id: "co-EVIL" }));
    expect(res.status).toBe(400);
    expect(captured.patch).toBeUndefined(); // never reached the write
  });

  it("400 rejects an invalid llm_provider_preference", async () => {
    setCompany("co1");
    setDb();
    expect((await PATCH(req({ llm_provider_preference: "openai" }))).status).toBe(400);
  });

  it("400 when no mutable fields are provided", async () => {
    setCompany("co1");
    setDb();
    expect((await PATCH(req({}))).status).toBe(400);
  });

  it("200 writes ONLY the allowlisted fields", async () => {
    setCompany("co1");
    setDb();
    const res = await PATCH(req({ name: "Acme", timezone: "UTC", llm_provider_preference: "deepseek" }));
    expect(res.status).toBe(200);
    expect(captured.patch).toEqual({ name: "Acme", timezone: "UTC", llm_provider_preference: "deepseek" });
  });

  it("400 for an unknown time zone or a blank name — nothing is written (review 2026-12-14)", async () => {
    setCompany("co1");
    setDb();
    expect((await PATCH(req({ timezone: "Mars/Olympus_Mons" }))).status).toBe(400);
    expect((await PATCH(req({ name: "   " }))).status).toBe(400);
    expect(captured.patch).toBeUndefined();
    expect((await PATCH(req({ timezone: "America/New_York" }))).status).toBe(200);
  });

  it("the reply carries the zone as stored, so a form shows the database's spelling (0587)", async () => {
    setCompany("co1");
    setDb(null, [{ id: "co1", timezone: "America/Chicago" }]);
    const res = await PATCH(req({ timezone: "america/chicago" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, timezone: "America/Chicago" });
    // The zone is only in the reply if the write asks for it back.
    expect(captured.select?.split(",").map((s) => s.trim())).toContain("timezone");
  });

  it("a stored row with no zone string adds no zone to the reply", async () => {
    setCompany("co1");
    setDb(null, [{ id: "co1" }]);
    expect(await (await PATCH(req({ name: "Acme" }))).json()).toEqual({ ok: true });
  });

  it("403 when the row rules refused the write (no error, no row)", async () => {
    setCompany("co1");
    setDb(null, []);
    expect((await PATCH(req({ name: "Acme" }))).status).toBe(403);
  });

  it("500 without leaking the raw DB error (CWE-209)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setCompany("co1");
    setDb({ message: "internal pg detail: companies rls" });
    const res = await PATCH(req({ name: "Acme" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("internal pg detail");
  });

  it("another 22023 from the database is not read as a refused time zone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setCompany("co1");
    setDb({ code: "22023", message: "some other bad parameter" });
    expect((await PATCH(req({ timezone: "America/Chicago" }))).status).toBe(500);
  });

  it("a time zone the database refuses (0587) is a 400 with a sentence, not a 500", async () => {
    setCompany("co1");
    setDb({ code: "22023", message: "Not a valid time zone: use a named zone such as America/New_York" });
    const res = await PATCH(req({ timezone: "America/Chicago" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/doesn't know that time zone/);
  });
});

describe("GET /api/settings — canEdit is the PATCH verdict", () => {
  const company = { id: "co1", name: "Acme", llm_provider_preference: null, timezone: "UTC" };
  const setRead = () =>
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: company, error: null }) }) }) }),
    });

  it("true for leadership", async () => {
    setCompany("co1", true);
    setRead();
    expect(await (await GET()).json()).toMatchObject({ canEdit: true, company: { id: "co1" } });
  });

  it("false for a member, so the page shows the form read-only", async () => {
    setCompany("co1", false);
    setRead();
    expect(await (await GET()).json()).toMatchObject({ canEdit: false });
  });
});
