import { describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "./_supabaseMock";

/**
 * The C.A.R.E inbox lists EVERY conversation still being worked plus the newest done ones (review 2026-12-14). One
 * capped read by last activity let newer closed threads push a waiting customer's open conversation out of the inbox.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import { createClient } from "@/lib/supabase/server";
import { fetchAgentInbox } from "../care";

const row = (id: string, status: string, at: string) => ({ id, company_id: "co1", customer_id: "c", status, channel: "chat", last_message_at: at, created_at: at });

describe("care inbox keeps open work", () => {
  it("an old open conversation is listed beside newer closed ones, newest activity first", async () => {
    const reads = [
      { data: [row("open-old", "open", "2026-01-01T00:00:00Z")], error: null }, // active, paged
      { data: [row("closed-new", "closed", "2026-12-01T00:00:00Z")], error: null }, // newest done
    ];
    let i = 0;
    const calls: Array<[string, unknown[]]> = [];
    vi.mocked(createClient).mockResolvedValue(makeSupabaseClient({ support_conversations: () => reads[i++] }, calls) as never);
    const out = await fetchAgentInbox();
    expect(out.map((c) => c.id)).toEqual(["closed-new", "open-old"]);
    expect(calls).toContainEqual(["not", ["status", "in", "(resolved,closed)"]]);
    expect(calls).toContainEqual(["in", ["status", ["resolved", "closed"]]]);
  });

  it("a failed read throws instead of an empty inbox", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ support_conversations: { data: null, error: { message: "connection reset" } } }, []) as never
    );
    await expect(fetchAgentInbox()).rejects.toThrow(/connection reset/);
  });
});
