import { beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { NextRequest } from "next/server";
import { VENDOR_COMPANY_ID } from "@/lib/crm/vendorCompanyId";

const auth = vi.hoisted(() => ({ ctx: null as null | { userId: string; companyId: string; role: string | null; isAdmin: boolean } }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: async () => auth.ctx }));

import { GET, HEAD } from "../route";

const OTHER = "33333333-3333-4333-8333-333333333333";
const req = () => new NextRequest("http://localhost/api/eloguard/download");
const as = (companyId: string) => ({ userId: "44444444-4444-4444-8444-444444444444", companyId, role: "member", isAdmin: false });

describe("/api/eloguard/download", () => {
  beforeEach(() => {
    auth.ctx = null;
    delete process.env.ELOGUARD_COMPANY_IDS;
  });

  it("refuses a caller who isn't signed in", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await HEAD(req())).status).toBe(401);
  });

  it("refuses a signed-in company that has no build, with a sentence", async () => {
    auth.ctx = as(OTHER);
    const r = await GET(req());
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toMatch(/doesn't have a build/);
    expect((await HEAD(req())).status).toBe(403);
  });

  it("answers HEAD with no body for a company that has a build", async () => {
    auth.ctx = as(OTHER);
    process.env.ELOGUARD_COMPANY_IDS = OTHER;
    const r = await HEAD(req());
    expect(r.status).toBe(204);
  });

  it("zips the extension folder for ELOSTATE staff: manifest at the top, no hidden files", async () => {
    auth.ctx = as(VENDOR_COMPANY_ID);
    const r = await GET(req());
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/zip");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="eloguard-\d+\.\d+\.\d+\.zip"$/);
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const zip = await JSZip.loadAsync(await r.arrayBuffer());
    const names = Object.keys(zip.files);
    expect(names).toContain("eloguard/manifest.json");
    expect(names).toContain("eloguard/icons/icon-128.png");
    expect(names.some((n) => /(^|\/)\.|(^|\/)keys\//.test(n))).toBe(false);
    const manifest = JSON.parse(await zip.file("eloguard/manifest.json")!.async("string")) as { name: string; manifest_version: number };
    expect(manifest.name).toBe("Eloguard");
    expect(manifest.manifest_version).toBe(3);
  });
});
