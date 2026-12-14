import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import type { ZodTypeAny } from "zod";

/**
 * POST /api/care/extension/rcd — a captured conversation (review 2026-12-14). Pins:
 *   · each message's seq is unique (media attach by seq, so a repeat lost its attachments silently);
 *   · an attachment that gets no row or no upload link is named in failedRefs, never dropped unsaid.
 */
const st = vi.hoisted(() => ({ mediaFail: new Set<string>(), signFail: false }));
vi.mock("@/lib/api/extensionGuard", () => ({
  guardExtensionRequest: async (req: Request, o: { schema: ZodTypeAny }) => {
    const parsed = o.schema.safeParse(await req.json());
    if (!parsed.success) return { ok: false, response: NextResponse.json({ error: "bad" }, { status: 400 }) };
    return { ok: true, user: { userId: "u1", companyId: "co1" }, body: parsed.data };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      insert: (row: Record<string, unknown> | Array<Record<string, unknown>>) => {
        if (table === "care_rcd_media") {
          const r = row as Record<string, unknown>;
          return Promise.resolve({ error: st.mediaFail.has(String(r.filename)) ? { message: "nope" } : null });
        }
        const rows = Array.isArray(row) ? row : [row];
        return {
          select: () =>
            table === "care_rcd_conversations"
              ? { single: async () => ({ data: { id: "conv1" }, error: null }) }
              : Promise.resolve({ data: rows.map((m, i) => ({ id: `m${i}`, seq: m.seq })), error: null }),
        };
      },
    }),
    storage: {
      from: () => ({
        createSignedUploadUrl: async (path: string) =>
          st.signFail ? { data: null, error: { message: "no" } } : { data: { signedUrl: `https://x/${path}`, token: "t" }, error: null },
      }),
    },
  }),
}));

import { POST } from "../route";

const req = (body: unknown) => new Request("http://x/api/care/extension/rcd", { method: "POST", body: JSON.stringify(body) }) as unknown as Parameters<typeof POST>[0];
const media = (ref: string) => ({ ref, type: "image" as const, filename: ref });

beforeEach(() => {
  st.mediaFail = new Set();
  st.signFail = false;
});

describe("POST /api/care/extension/rcd", () => {
  it("a repeated seq is refused (400), not stored with lost attachments", async () => {
    const res = await POST(req({ channel: "web", messages: [{ seq: 1, text: "a" }, { seq: 1, text: "b", media: [media("r1")] }] }));
    expect(res.status).toBe(400);
  });

  it("every attachment gets an upload; none failed", async () => {
    const j = await (await POST(req({ channel: "web", messages: [{ seq: 1, text: "a", media: [media("r1"), media("r2")] }] }))).json();
    expect(j.uploads.map((u: { ref: string }) => u.ref)).toEqual(["r1", "r2"]);
    expect(j.failedRefs).toEqual([]);
  });

  it("an attachment whose row fails is named in failedRefs", async () => {
    st.mediaFail.add("r2");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const j = await (await POST(req({ channel: "web", messages: [{ seq: 1, text: "a", media: [media("r1"), media("r2")] }] }))).json();
    err.mockRestore();
    expect(j.uploads.map((u: { ref: string }) => u.ref)).toEqual(["r1"]);
    expect(j.failedRefs).toEqual(["r2"]);
  });

  it("an attachment with no upload link is named in failedRefs", async () => {
    st.signFail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const j = await (await POST(req({ channel: "web", messages: [{ seq: 1, text: "a", media: [media("r1")] }] }))).json();
    err.mockRestore();
    expect(j.uploads).toEqual([]);
    expect(j.failedRefs).toEqual(["r1"]);
  });
});
