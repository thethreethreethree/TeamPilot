import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const insert = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert }) }) }));

import { writeCoachVerdictEvent } from "../verdictEvents";

describe("coach verdict events are server-written (2026-12-14)", () => {
  beforeEach(() => {
    insert.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("writes the caller's company and the caller as actor", async () => {
    insert.mockResolvedValue({ error: null });
    const ok = await writeCoachVerdictEvent({ companyId: "co1", actorId: "u1", kind: "coach.message_graded", subject: "chat_topic:t1", payload: { grade: "productive" } });
    expect(ok).toBe(true);
    expect(insert).toHaveBeenCalledWith({ company_id: "co1", actor: "u1", kind: "coach.message_graded", subject: "chat_topic:t1", payload: { grade: "productive" } });
  });

  it("a failed write is reported, not thrown", async () => {
    insert.mockResolvedValue({ error: { message: "denied" } });
    expect(await writeCoachVerdictEvent({ companyId: "co1", actorId: "u1", kind: "coach.analyze_returned", subject: null, payload: {} })).toBe(false);
  });
});
