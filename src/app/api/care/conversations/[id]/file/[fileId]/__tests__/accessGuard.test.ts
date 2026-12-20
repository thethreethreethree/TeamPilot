import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Customer file-access guard on GET /api/care/conversations/[id]/file/[fileId]. Distinct from the plain
 * conversation IDOR check: even within a customer's OWN (token-authorized) conversation, they may only
 * download a file that is (a) linked to THAT conversation, and (b) access_role === 'everyone'. This stops
 * two real leaks: a file from another conversation, and an INTERNAL/admin-only file an agent attached to
 * the thread (customers must never pull an admins-only attachment via the inline link). Previously untested.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/data/care", () => ({ getCareConversationByToken: vi.fn() }));
vi.mock("@/lib/storage/assets", () => ({
  signAssetUrl: vi.fn(() => Promise.resolve("https://signed/url")),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { GET } from "@/app/api/care/conversations/[id]/file/[fileId]/route";
import { getCareConversationByToken } from "@/lib/data/care";
import { createAdminClient } from "@/lib/supabase/admin";

const req = (token?: string) =>
  ({ headers: { get: (k: string) => (k === "x-care-session" ? token ?? null : null) } }) as never;
const ctx = (id: string, fileId: string) => ({ params: Promise.resolve({ id, fileId }) });

// admin.from("files").select(...).eq("id",fileId).is("deprecated_at",null).maybeSingle() → { data }
// admin.from("support_messages") is the internal-note check (review 2026-12-21): `notes` rows mean the file was
// attached to an internal note.
const adminReturning = (data: unknown, error: { message: string } | null = null, notes: unknown[] = []) => ({
  from: (t: string) =>
    t === "support_messages"
      ? { select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ limit: () => Promise.resolve({ data: notes, error: null }) }) }) }) }) }
      : { select: () => ({ eq: () => ({ is: () => ({ maybeSingle: () => Promise.resolve({ data, error }) }) }) }) },
});

const fileRow = (over: Record<string, unknown>) => ({
  storage_path: "co/rec.png",
  title: "t",
  mime_type: "image/png",
  size_bytes: 1,
  linked_conversation_id: "a2e653d5-609c-4b02-8ae5-3c8fc81bf016",
  access_role: "everyone",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  // The token authorizes a2e653d5-609c-4b02-8ae5-3c8fc81bf016, and the caller asks for a2e653d5-609c-4b02-8ae5-3c8fc81bf016 (so the plain IDOR check passes and we
  // isolate the FILE guard).
  vi.mocked(getCareConversationByToken).mockResolvedValue({ id: "a2e653d5-609c-4b02-8ae5-3c8fc81bf016" } as never);
});

describe("GET customer file/[fileId] — access guard", () => {
  it("503 (not 'File not found') when the file read FAILS — review 2026-12-14", async () => {
    vi.mocked(createAdminClient).mockReturnValue(adminReturning(null, { message: "connection reset" }) as never);
    const res = await GET(req("tok"), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "276d37b6-0e84-45ce-81b9-2ab6f575c0b4"));
    expect(res.status).toBe(503);
  });

  it("404 when the file belongs to ANOTHER conversation (linked_conversation_id mismatch)", async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      adminReturning(fileRow({ linked_conversation_id: "5012bafc-7de0-410e-8851-ca978c6cb6b1" })) as never
    );
    expect((await GET(req("tok"), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "1627bbca-cdba-47a1-839d-f24c5b6383c1"))).status).toBe(404);
  });

  it("404 when the file is INTERNAL (access_role !== 'everyone') — no downloading an admin-only attachment", async () => {
    vi.mocked(createAdminClient).mockReturnValue(
      adminReturning(fileRow({ access_role: "admins" })) as never
    );
    expect((await GET(req("tok"), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "1627bbca-cdba-47a1-839d-f24c5b6383c1"))).status).toBe(404);
  });

  it("404 for a file an agent attached to an internal note (review 2026-12-21)", async () => {
    vi.mocked(createAdminClient).mockReturnValue(adminReturning(fileRow({}), null, [{ id: "m1" }]) as never);
    expect((await GET(req("tok"), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "1627bbca-cdba-47a1-839d-f24c5b6383c1"))).status).toBe(404);
  });

  it("200 for an 'everyone' file linked to the customer's OWN conversation", async () => {
    vi.mocked(createAdminClient).mockReturnValue(adminReturning(fileRow({})) as never);
    const res = await GET(req("tok"), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "1627bbca-cdba-47a1-839d-f24c5b6383c1"));
    expect(res.status).toBe(200);
    expect((await res.json()).downloadUrl).toBeTruthy();
  });
});

/**
 * OUTER conversation gate (IDOR) — distinct from the file guard above. The tests above isolate the file
 * guard by making conv.id === id; these lock the gate that runs FIRST: a caller may only ever reach a file
 * on the conversation their OWN token authorizes. Without this, a customer with a valid token for their own
 * conversation could swap the URL `id` to another conversation and pull its file. Previously untested.
 */
describe("GET customer file/[fileId] — outer conversation gate", () => {
  it("401 when no x-care-session token is presented", async () => {
    const res = await GET(req(undefined), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "1627bbca-cdba-47a1-839d-f24c5b6383c1"));
    expect(res.status).toBe(401);
    // Must reject before ever resolving the token or touching storage.
    expect(getCareConversationByToken).not.toHaveBeenCalled();
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("404 when the token is invalid/expired (resolves to no conversation)", async () => {
    vi.mocked(getCareConversationByToken).mockResolvedValue(null as never);
    const res = await GET(req("bad-tok"), ctx("a2e653d5-609c-4b02-8ae5-3c8fc81bf016", "1627bbca-cdba-47a1-839d-f24c5b6383c1"));
    expect(res.status).toBe(404);
    // Never reaches the file lookup with an unauthenticated caller.
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("404 (IDOR) when the token authorizes a2e653d5-609c-4b02-8ae5-3c8fc81bf016 but the URL asks for a DIFFERENT conversation", async () => {
    // beforeEach: token → { id: "a2e653d5-609c-4b02-8ae5-3c8fc81bf016" }. Caller requests 5012bafc-7de0-410e-8851-ca978c6cb6b1, so conv.id !== id.
    const res = await GET(req("tok"), ctx("5012bafc-7de0-410e-8851-ca978c6cb6b1", "1627bbca-cdba-47a1-839d-f24c5b6383c1"));
    expect(res.status).toBe(404);
    // The mismatch must short-circuit BEFORE any file lookup — the other conversation's file is never read.
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
