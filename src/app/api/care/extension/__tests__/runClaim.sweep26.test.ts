import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * The extensions' paid tools hold a run claim while the model runs (sweep 2026-12-26): C.A.R.E's Ask Coach, Dissect,
 * Spawn task and Summarize, and the Sales Coach's Prospect Intel. None saves its answer, so a second press while the
 * first was still running paid the model again. The real withAiRunClaim runs here over a stand-in once_claims store:
 * the second press during the first gets the 409 busy answer, and the paid helper runs once.
 */
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["claim", c.key]);
    if (claims.held.has(c.key)) return "taken";
    claims.held.add(c.key);
    return "won";
  },
  releaseOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["release", c.key]);
    claims.held.delete(c.key);
  },
  releaseStaleOnce: async () => false,
}));
// The name lookups read nothing here; the claim gets a stand-in client.
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => { throw new Error("no db in test"); } }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
const st = vi.hoisted(() => ({ body: {} as Record<string, unknown> }));
vi.mock("@/lib/api/validate", () => ({ readBody: vi.fn(async () => st.body) }));
vi.mock("@/lib/api/extensionAuth", () => ({
  requireEntitledExtensionUser: vi.fn(async () => ({ ok: true, user: { userId: "11111111-1111-4111-8111-111111111111", companyId: "co1" } })),
}));
vi.mock("@/lib/care/config", () => ({ getProductContextForTenant: vi.fn(async () => "PRODUCT CONTEXT") }));
vi.mock("@/lib/coach/v5/prompt", () => ({ buildSystemPrompt: vi.fn(() => "SYS"), buildUserMessage: vi.fn(() => "USER") }));
vi.mock("@/lib/coach/v5/memory", () => ({ loadCoachMemory: vi.fn(async () => ({})), renderMemoryForPrompt: vi.fn(() => "") }));
vi.mock("@/lib/taskSpawn/prompt", () => ({ buildSpawnSystemPrompt: vi.fn(() => "SYS"), buildSpawnUserMessage: vi.fn(() => "USER") }));
vi.mock("@/lib/claude", () => ({ analyzeCoachV5: vi.fn(), spawnTask: vi.fn(), generateCareReply: vi.fn() }));
vi.mock("@/lib/dissect/engine", () => {
  class DissectUnavailableError extends Error {}
  return { generateConversationDissect: vi.fn(), DissectUnavailableError };
});
vi.mock("@/lib/coach/extension/repName", () => ({ resolveRepName: vi.fn(async () => "Dana Rep") }));
vi.mock("@/lib/coach/extension/salesTextDissect", () => {
  class SalesTextDissectUnavailableError extends Error {}
  return { generateSalesTextDissect: vi.fn(), SalesTextDissectUnavailableError };
});

import { POST as coachPOST } from "@/app/api/care/extension/coach/route";
import { POST as dissectPOST } from "@/app/api/care/extension/dissect/route";
import { POST as spawnPOST } from "@/app/api/care/extension/spawn/route";
import { POST as summarizePOST } from "@/app/api/care/extension/summarize/route";
import { POST as salesDissectPOST } from "@/app/api/coach/extension/dissect/route";
import { analyzeCoachV5, spawnTask, generateCareReply } from "@/lib/claude";
import { generateConversationDissect } from "@/lib/dissect/engine";
import { generateSalesTextDissect } from "@/lib/coach/extension/salesTextDissect";
import { requireEntitledExtensionUser } from "@/lib/api/extensionAuth";
import { careCoachRunKey, careDissectRunKey, careSpawnRunKey, careSummarizeRunKey, salesDissectRunKey } from "@/lib/care/extensionRunKeys";

const U = "11111111-1111-4111-8111-111111111111";
const req = {} as never;

type Case = {
  name: string;
  post: (r: never) => Promise<NextResponse | Response>;
  paid: ReturnType<typeof vi.fn>;
  body: Record<string, unknown>;
  key: string;
  answer: unknown;
};
const cases: Case[] = [
  {
    name: "care/extension/coach",
    post: coachPOST,
    paid: vi.mocked(analyzeCoachV5) as never,
    body: { conversation: "Customer: where is my refund?", draft: "Sorry for the wait" },
    key: careCoachRunKey(U, { conversation: "Customer: where is my refund?", draft: "Sorry for the wait" }),
    answer: { text: JSON.stringify({ classification: "correct", needsImprovement: false, conversationStarters: [] }) },
  },
  {
    name: "care/extension/dissect",
    post: dissectPOST,
    paid: vi.mocked(generateConversationDissect) as never,
    body: { conversation: "Customer: where is my refund?" },
    key: careDissectRunKey(U, { conversation: "Customer: where is my refund?" }),
    answer: { hasSignal: false },
  },
  {
    name: "care/extension/spawn",
    post: spawnPOST,
    paid: vi.mocked(spawnTask) as never,
    body: { conversation: "Customer: where is my refund?" },
    key: careSpawnRunKey(U, { conversation: "Customer: where is my refund?" }),
    answer: { text: JSON.stringify({ title: "Refund", description: "d", steps: ["a"] }) },
  },
  {
    name: "care/extension/summarize",
    post: summarizePOST,
    paid: vi.mocked(generateCareReply) as never,
    body: { conversation: "Customer: where is my refund?" },
    key: careSummarizeRunKey(U, { conversation: "Customer: where is my refund?" }),
    answer: { text: "A summary." },
  },
  {
    name: "coach/extension/dissect",
    post: salesDissectPOST,
    paid: vi.mocked(generateSalesTextDissect) as never,
    body: { conversation: "Prospect: send me pricing", lastSpeaker: "customer" },
    key: salesDissectRunKey(U, { conversation: "Prospect: send me pricing" }),
    answer: { hasSignal: false },
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  claims.held.clear();
  claims.calls = [];
});

describe.each(cases)("$name run claim (sweep 2026-12-26)", (c) => {
  it("a second press while the first is still running gets the 409 busy answer, and the model is paid once", async () => {
    st.body = c.body;
    let finish: (v: unknown) => void = () => {};
    c.paid.mockImplementation(() => new Promise((r) => { finish = r; }));
    const first = c.post(req);
    // Let the first press reach the paid step and hold its claim.
    await vi.waitFor(() => expect(c.paid).toHaveBeenCalledTimes(1));
    const second = await c.post(req);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    finish(c.answer);
    expect((await first).status).toBe(200);
    expect(c.paid).toHaveBeenCalledTimes(1);
    expect(claims.calls).toEqual([["claim", c.key], ["claim", c.key], ["release", c.key]]);
  });

  it("the claim is given back when the run ends, so the next press runs; a refused caller takes no claim", async () => {
    st.body = c.body;
    c.paid.mockResolvedValue(c.answer as never);
    expect((await c.post(req)).status).toBe(200);
    expect((await c.post(req)).status).toBe(200);
    expect(c.paid).toHaveBeenCalledTimes(2);
    claims.calls = [];
    vi.mocked(requireEntitledExtensionUser).mockResolvedValueOnce({ ok: false, response: NextResponse.json({ error: "locked" }, { status: 402 }) } as never);
    expect((await c.post(req)).status).toBe(402);
    expect(claims.calls).toEqual([]);
  });
});
