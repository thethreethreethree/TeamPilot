import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A follow-up read that FAILS is not "nothing there" (review 2026-12-14).
 *  · recordDurabilityOutcome: after a 0-row update it reads the check to tell already-recorded from not-found; a
 *    failed read answered not_found, telling the agent a recorded check had vanished.
 *  · togglePin: it probes for a pin to decide pin vs unpin; a failed probe read as "not pinned" turned an unpin
 *    into a second pin.
 */

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(), supabaseEnabled: true }));
vi.mock("../userContext", () => ({ loadUserContext: vi.fn(async () => ({ companyId: "co1" })) }));

import { createClient as serverClient } from "@/lib/supabase/server";
import { createClient as browserClient } from "@/lib/supabase/client";
import { recordDurabilityOutcome } from "../care";
import { togglePin } from "../chats";

const readErr = { code: "57014", message: "statement timeout" };

/** Every chain method returns the builder; the awaited/terminal results are scripted per call. */
function builder(terminal: { maybeSingle?: unknown; select?: unknown }, writes: string[]) {
  const b: Record<string, unknown> = {};
  for (const k of ["eq", "is", "order", "limit"]) b[k] = () => b;
  b.update = () => (writes.push("update"), { eq: () => ({ is: () => ({ select: async () => terminal.select }) }) });
  b.insert = async () => (writes.push("insert"), { error: null });
  b.delete = () => (writes.push("delete"), { eq: async () => ({ error: null }) });
  b.select = () => b;
  b.maybeSingle = async () => terminal.maybeSingle;
  return b;
}

beforeEach(() => vi.clearAllMocks());

describe("recordDurabilityOutcome", () => {
  it("a failed follow-up read throws instead of answering not_found", async () => {
    const writes: string[] = [];
    (serverClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: () => builder({ select: { data: [], error: null }, maybeSingle: { data: null, error: readErr } }, writes),
    });
    await expect(recordDurabilityOutcome({ checkId: "c1", outcome: "held" })).rejects.toThrow(/statement timeout/);
  });

  it("a check that is really missing is still not_found", async () => {
    const writes: string[] = [];
    (serverClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      from: () => builder({ select: { data: [], error: null }, maybeSingle: { data: null, error: null } }, writes),
    });
    expect(await recordDurabilityOutcome({ checkId: "c1", outcome: "held" })).toBe("not_found");
  });
});

describe("togglePin", () => {
  it("a failed probe throws and writes nothing — never a guessed pin", async () => {
    const writes: string[] = [];
    (browserClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: () => builder({ maybeSingle: { data: null, error: readErr } }, writes),
    });
    await expect(togglePin({ topicId: "t1", messageId: "m1" })).rejects.toThrow(/statement timeout/);
    expect(writes).toEqual([]);
  });

  it("no pin found: pins", async () => {
    const writes: string[] = [];
    (browserClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: () => builder({ maybeSingle: { data: null, error: null } }, writes),
    });
    expect(await togglePin({ topicId: "t1", messageId: "m1" })).toBe(true);
    expect(writes).toEqual(["insert"]);
  });
});
