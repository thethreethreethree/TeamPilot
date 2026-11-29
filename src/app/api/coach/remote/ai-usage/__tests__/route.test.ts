import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** GET /api/coach/remote/ai-usage (0403). Pinned: company admins only; the company is the caller's; months fold into totals; a failed read is a 500, never "no use". */
const st = vi.hoisted(() => ({ ctx: null as Record<string, unknown> | null, rows: [] as unknown[], error: null as unknown, args: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: (_fn: string, a: unknown) => (st.args.push(a), { range: async () => ({ data: st.error ? null : st.rows, error: st.error }) }) }),
}));
import { GET } from "../route";

const get = (q = "") => GET(new NextRequest(`http://x/api/coach/remote/ai-usage${q}`));
beforeEach(() => {
  st.ctx = { userId: "u1", companyId: "co1", isAdmin: true };
  st.rows = [];
  st.error = null;
  st.args = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});
describe("AI usage", () => {
  it("not a company admin → 403; signed out → 401", async () => {
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
    expect((await get()).status).toBe(403);
    st.ctx = null;
    expect((await get()).status).toBe(401);
    expect(st.args).toEqual([]);
  });
  it("the caller's company; features named; months totalled, newest first", async () => {
    st.rows = [
      { month: "2026-11-01", engine: "pitch_score", calls: "4", input_tokens: "1000", output_tokens: "200", audio_seconds: "0" },
      { month: "2026-11-01", engine: "stt_batch", calls: 2, input_tokens: 0, output_tokens: 0, audio_seconds: 90 },
      { month: "2026-10-01", engine: "rss_ask_coach", calls: 1, input_tokens: 50, output_tokens: 10, audio_seconds: 0 },
    ];
    const j = await (await get("?months=6")).json();
    expect((st.args[0] as { p_company: string }).p_company).toBe("co1");
    expect(j.months.map((m: { month: string }) => m.month)).toEqual(["2026-11", "2026-10"]);
    expect(j.months[0]).toMatchObject({ calls: 6, inputTokens: 1000, outputTokens: 200, audioMinutes: 1.5 });
    expect(j.months[0].features[0].label).toBe("Scoring calls");
  });
  it("seconds are summed before rounding: a few seconds still show as some audio", async () => {
    st.rows = [
      { month: "2026-11-01", engine: "stt_batch", calls: 1, input_tokens: 0, output_tokens: 0, audio_seconds: 2 },
      { month: "2026-11-01", engine: "stt_doorlog", calls: 1, input_tokens: 0, output_tokens: 0, audio_seconds: 2 },
    ];
    const j = await (await get()).json();
    expect(j.months[0].audioMinutes).toBe(0.1);
    expect(j.months[0].features[0]).toMatchObject({ audioMinutes: 0, hasAudio: true });
  });
  it("a failed read is a 500, not an empty meter", async () => {
    st.error = { message: "down" };
    expect((await get()).status).toBe(500);
  });
});
