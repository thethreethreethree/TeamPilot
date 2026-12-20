import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({ auth: { ok: true, isAdmin: true, companyId: "co1" } as Record<string, unknown>, uploads: [] as string[], order: [] as string[], clearError: null as null | { message: string } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: async () => st.auth }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: async (path: string) => { st.uploads.push(path); return { error: null }; },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://s/${path}` } }),
        remove: async () => { st.order.push("remove"); return { error: null }; },
      }),
    },
    from: () => ({
      upsert: async () => ({ error: null }),
      update: () => ({ eq: async () => { st.order.push("clear"); return { error: st.clearError }; } }),
    }),
  }),
}));

import { POST, DELETE } from "../route";
import { bytesMatchImageType } from "@/lib/storage/imageBytes";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
function req(bytes: Uint8Array, type: string, name = "logo") {
  const fd = new FormData();
  fd.set("file", new File([bytes as BlobPart], name, { type }));
  return new NextRequest("http://x/api/care/agent/tenant/logo", { method: "POST", body: fd });
}

beforeEach(() => { st.auth = { ok: true, isAdmin: true, companyId: "co1" }; st.uploads = []; st.order = []; st.clearError = null; });

describe("DELETE tenant logo", () => {
  const del = () => DELETE(new NextRequest("http://x/api/care/agent/tenant/logo", { method: "DELETE" }));
  it("clears the saved address before removing the files", async () => {
    expect((await del()).status).toBe(200);
    expect(st.order).toEqual(["clear", "remove"]);
  });
  it("a failed clear removes nothing, so the widget never points at a missing file", async () => {
    st.clearError = { message: "boom" };
    expect((await del()).status).toBe(500);
    expect(st.order).toEqual(["clear"]);
  });
});

describe("POST tenant logo", () => {
  it("stores a real PNG under the company's own path", async () => {
    const res = await POST(req(PNG, "image/png"));
    expect(res.status).toBe(200);
    expect(st.uploads).toEqual(["co1/widget-logo.png"]);
  });

  it("an SVG is refused (it can carry script and the bucket is public)", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const res = await POST(req(svg, "image/svg+xml"));
    expect(res.status).toBe(400);
    expect(st.uploads).toEqual([]);
  });

  it("HTML or SVG declared as a PNG is refused by its bytes", async () => {
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const res = await POST(req(html, "image/png"));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/isn't a real/);
    expect(st.uploads).toEqual([]);
  });

  it("someone who is not a company admin uploads nothing", async () => {
    st.auth = { ok: true, isAdmin: false, companyId: "co1" };
    expect((await POST(req(PNG, "image/png"))).status).toBe(403);
    expect(st.uploads).toEqual([]);
  });
});

describe("bytesMatchImageType", () => {
  it("knows each allowed signature and refuses a mismatch", () => {
    expect(bytesMatchImageType("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(bytesMatchImageType("image/webp", new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBe(true);
    expect(bytesMatchImageType("image/x-icon", new Uint8Array([0, 0, 1, 0, 1]))).toBe(true);
    expect(bytesMatchImageType("image/jpeg", PNG)).toBe(false);
    expect(bytesMatchImageType("image/svg+xml", PNG)).toBe(false);
  });
});
