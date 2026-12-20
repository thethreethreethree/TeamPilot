import { describe, it, expect } from "vitest";
import { parseCallSearch, runCallSearch } from "../search";

/**
 * Day-only From/To (review 2026-12-20): "to 15 December" was midnight UTC at the START of the 15th, so it left that day
 * out and from = to found nothing. A day now runs from its company-timezone midnight through the end of the day.
 */
function recordingDb(sessions: Array<Record<string, unknown>>) {
  const seen: Array<{ op: string; args: unknown[] }> = [];
  const db = {
    from: (t: string) => {
      const ops: Array<{ op: string; args: unknown[] }> = [];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "not", "eq", "in", "range", "gte", "lte", "lt"]) b[m] = (...args: unknown[]) => (ops.push({ op: m, args }), t === "coaching_sessions" && ["gte", "lte", "lt"].includes(m) && seen.push({ op: m, args }), b);
      b.then = (res: (v: unknown) => unknown) => {
        if (t !== "coaching_sessions") return res({ data: [], error: null });
        const rows = sessions.filter((s) => ops.every(({ op, args }) => {
          if (args[0] !== "started_at") return true;
          const at = String(s.started_at);
          return op === "gte" ? at >= String(args[1]) : op === "lt" ? at < String(args[1]) : op === "lte" ? at <= String(args[1]) : true;
        }));
        return res({ data: rows, error: null });
      };
      return b;
    },
  } as never;
  return { db, seen };
}

describe("call search — day-only dates in the company's timezone", () => {
  const S = (id: string, at: string) => ({ id, agent_id: "r1", context: "phone", client_label: null, started_at: at, outcome: null });
  const sessions = [
    S("late-14th-la", "2026-12-15T07:30:00.000Z"), // 23:30 on the 14th in Los Angeles
    S("15th-la", "2026-12-15T20:00:00.000Z"), // noon on the 15th
    S("late-15th-la", "2026-12-16T07:30:00.000Z"), // 23:30 on the 15th
    S("16th-la", "2026-12-16T09:00:00.000Z"), // 01:00 on the 16th
  ];
  it("from = to = one day finds that whole day where the company is, and nothing either side", async () => {
    const p = parseCallSearch(new URLSearchParams("from=2026-12-15&to=2026-12-15"));
    if ("error" in p) throw new Error(p.error);
    expect(p.filters).toMatchObject({ from: "2026-12-15", to: "2026-12-15" });
    const { db, seen } = recordingDb(sessions);
    const r = await runCallSearch(db, { ...p.filters, timeZone: "America/Los_Angeles" });
    if (!r.ok) throw new Error(r.error);
    expect(r.rows.map((x) => x.sessionId).sort()).toEqual(["15th-la", "late-15th-la"]);
    expect(seen).toEqual([{ op: "gte", args: ["started_at", "2026-12-15T08:00:00.000Z"] }, { op: "lt", args: ["started_at", "2026-12-16T08:00:00.000Z"] }]);
  });
  it("without a timezone the day is the UTC day; an exact time is still inclusive", async () => {
    const { db, seen } = recordingDb(sessions);
    await runCallSearch(db, { from: "2026-12-15", to: "2026-12-16T07:30:00.000Z" });
    expect(seen).toEqual([{ op: "gte", args: ["started_at", "2026-12-15T00:00:00.000Z"] }, { op: "lte", args: ["started_at", "2026-12-16T07:30:00.000Z"] }]);
  });
});
