import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "./_supabaseMock";

/** 0592: two starts with one id at the same moment make one conversation; the loser answers with the winner's. */
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import { createAdminClient } from "@/lib/supabase/admin";
import { createCareConversation, findCareConversationByStartRequest } from "../care";

const ROW = { id: "c1", company_id: "co", session_token: "t1", status: "open", source: "web_widget", ai_responding: true, created_at: "2026-12-25T04:00:00Z" };
let calls: Array<[string, unknown[]]>;
const mock = (byTable: Record<string, unknown>) => vi.mocked(createAdminClient).mockReturnValue(makeSupabaseClient(byTable, calls) as never);

beforeEach(() => {
  calls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createCareConversation with a start id", () => {
  it("stores the id with the new conversation", async () => {
    mock({ support_conversations: { data: ROW, error: null } });
    const c = await createCareConversation({ companyId: "co", startRequestId: "abcdefgh-1" });
    expect(c?.id).toBe("c1");
    expect(c?.replayed).toBeUndefined();
    expect(calls.find(([m]) => m === "insert")?.[1][0]).toMatchObject({ start_request_id: "abcdefgh-1" });
  });

  it("a unique clash on the id answers with the conversation that won, marked as a replay", async () => {
    const seq = [{ data: null, error: { code: "23505", message: "duplicate key" } }, { data: ROW, error: null }];
    mock({ support_conversations: () => seq.shift() });
    const c = await createCareConversation({ companyId: "co", startRequestId: "abcdefgh-1" });
    expect(c).toMatchObject({ id: "c1", sessionToken: "t1", replayed: true });
  });

  it("a clash on an id older than the window makes a new conversation without the id, never a failure (supervisor round 38)", async () => {
    const NEW = { ...ROW, id: "c2", session_token: "t2" };
    const seq = [{ data: null, error: { code: "23505", message: "duplicate key" } }, { data: null, error: null }, { data: NEW, error: null }];
    mock({ support_conversations: () => seq.shift() });
    const c = await createCareConversation({ companyId: "co", startRequestId: "abcdefgh-1" });
    expect(c).toMatchObject({ id: "c2", sessionToken: "t2" });
    expect(c?.replayed).toBeUndefined();
    const inserts = calls.filter(([m]) => m === "insert").map(([, a]) => a[0] as Record<string, unknown>);
    expect(inserts).toHaveLength(2);
    expect(inserts[1]).not.toHaveProperty("start_request_id");
  });

  it("a clash whose lookup failed makes nothing more and answers null", async () => {
    const seq = [{ data: null, error: { code: "23505", message: "duplicate key" } }, { data: null, error: { message: "timeout" } }];
    mock({ support_conversations: () => seq.shift() });
    expect(await createCareConversation({ companyId: "co", startRequestId: "abcdefgh-1" })).toBeNull();
    expect(calls.filter(([m]) => m === "insert")).toHaveLength(1);
  });

  it("a clash with no id is a failure, as before", async () => {
    mock({ support_conversations: { data: null, error: { code: "23505", message: "duplicate key" } } });
    expect(await createCareConversation({ companyId: "co" })).toBeNull();
  });
});

describe("before 0592 is applied", () => {
  const missing = { code: "42703", message: 'column "start_request_id" of relation "support_conversations" does not exist' };
  it("the conversation is still made, without the id", async () => {
    const seq = [{ data: null, error: missing }, { data: ROW, error: null }];
    mock({ support_conversations: () => seq.shift() });
    expect(await createCareConversation({ companyId: "co", startRequestId: "abcdefgh-1" })).toMatchObject({ id: "c1" });
    const inserts = calls.filter(([m]) => m === "insert").map(([, a]) => a[0] as Record<string, unknown>);
    expect(inserts).toHaveLength(2);
    expect(inserts[1]).not.toHaveProperty("start_request_id");
  });
  it("the lookup finds nothing rather than failing", async () => {
    mock({ support_conversations: { data: null, error: missing } });
    expect(await findCareConversationByStartRequest("co", "abcdefgh-1")).toBeNull();
  });
});

describe("findCareConversationByStartRequest", () => {
  it("looks only in the company, by the id, within the last ten minutes", async () => {
    mock({ support_conversations: { data: ROW, error: null } });
    const before = Date.now();
    expect(await findCareConversationByStartRequest("co", "abcdefgh-1")).toMatchObject({ id: "c1" });
    expect(calls).toContainEqual(["eq", ["company_id", "co"]]);
    expect(calls).toContainEqual(["eq", ["start_request_id", "abcdefgh-1"]]);
    const since = calls.find(([m, a]) => m === "gte" && a[0] === "created_at")?.[1][1] as string;
    expect(before - Date.parse(since)).toBeGreaterThanOrEqual(10 * 60_000 - 50);
    expect(before - Date.parse(since)).toBeLessThan(10 * 60_000 + 1000);
  });
  it("a failed read says so, never null", async () => {
    mock({ support_conversations: { data: null, error: { message: "timeout" } } });
    expect(await findCareConversationByStartRequest("co", "abcdefgh-1")).toBe("failed");
  });
});
