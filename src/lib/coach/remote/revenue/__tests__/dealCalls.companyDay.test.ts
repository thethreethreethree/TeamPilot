import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-20: the AI reads over a deal label each call by its day, and that day is the company's, not UTC's —
 * an evening call in Los Angeles was dated the next day. A zone that can't be read keeps the UTC day.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/coach/remote/followThrough", () => ({
  loadLines: vi.fn(async () => ({ version: 1, lines: [{ seq: 1, speaker: "customer", text: "Hi", atMs: 0 }] })),
}));
const st = vi.hoisted(() => ({ zone: "America/Los_Angeles" as string | null, zoneErr: null as null | { message: string }, zoneThrows: false }));
import { loadCallsByIds } from "../dealCalls";
import { callsBlock } from "../playbook";
import { readCompanyZone } from "@/lib/datetime/companyZone";

const db = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order"]) q[m] = () => q;
    q.then = (r: (v: unknown) => unknown) =>
      r({ data: table === "coaching_sessions" ? [{ id: "s1", company_id: "co1", started_at: "2026-12-08T02:00:00Z", audio_started_at: null, context: "phone", session_kind: "sales" }] : [], error: null });
    q.maybeSingle = async () => {
      if (st.zoneThrows) throw new Error("no such table");
      return { data: { timezone: st.zone }, error: st.zoneErr };
    };
    return q;
  },
} as never;

beforeEach(() => {
  st.zone = "America/Los_Angeles";
  st.zoneErr = null;
  st.zoneThrows = false;
});

describe("a deal's calls are dated on the company day", () => {
  it("an evening Pacific call is the 7th, and the prompt says so", async () => {
    const calls = await loadCallsByIds(db, ["s1"]);
    expect(calls).not.toBe("failed");
    expect((calls as Array<{ day?: string }>)[0]!.day).toBe("2026-12-07");
    expect(callsBlock(calls as never, () => "")).toContain("call on 2026-12-07");
  });
  it("no zone, a failed zone read or a throwing one keeps the UTC day; the calls still load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const set of [() => (st.zone = null), () => (st.zoneErr = { message: "boom" }), () => (st.zoneThrows = true)]) {
      st.zone = "America/Los_Angeles";
      st.zoneErr = null;
      st.zoneThrows = false;
      set();
      const calls = await loadCallsByIds(db, ["s1"]);
      expect((calls as Array<{ day?: string }>)[0]!.day).toBe("2026-12-08");
    }
  });
  it("a call list built without a day falls back to the UTC day", () => {
    expect(callsBlock([{ sessionId: "s1", startedAt: "2026-12-08T02:00:00Z", lines: [] }], () => "")).toContain("call on 2026-12-08");
  });
  it("readCompanyZone: no company is no read", async () => {
    expect(await readCompanyZone(db, null, "t")).toBeNull();
  });
});
