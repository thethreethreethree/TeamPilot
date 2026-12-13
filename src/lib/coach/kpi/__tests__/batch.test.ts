import { describe, it, expect } from "vitest";
import { latestRunByAgent, pickAgentBatch } from "../batch";

describe("KPI cron agent batch", () => {
  it("puts agents with no snapshot first, then the stalest", () => {
    const last = new Map([
      ["a", "2026-12-13T00:00:00Z"],
      ["b", "2026-12-11T00:00:00Z"],
    ]);
    expect(pickAgentBatch(["a", "b", "c"], last, 3)).toEqual(["c", "b", "a"]);
  });

  it("reaches every agent across runs instead of repeating the first batch", () => {
    const agents = ["a", "b", "c", "d", "e"];
    const last = new Map<string, string>();
    const seen = new Set<string>();
    for (let run = 0; run < 3; run++) {
      const batch = pickAgentBatch(agents, last, 2);
      for (const id of batch) {
        seen.add(id);
        last.set(id, `2026-12-1${run}T00:00:00Z`);
      }
    }
    expect([...seen].sort()).toEqual(agents);
  });

  it("keeps each agent's latest run", () => {
    const m = latestRunByAgent([
      { agent_id: "a", computed_at: "2026-12-10T00:00:00Z" },
      { agent_id: "a", computed_at: "2026-12-12T00:00:00Z" },
      { agent_id: "a", computed_at: "2026-12-11T00:00:00Z" },
    ]);
    expect(m.get("a")).toBe("2026-12-12T00:00:00Z");
  });

  it("falls back to agent_id order when nothing has run", () => {
    expect(pickAgentBatch(["c", "a", "b"], new Map(), 2)).toEqual(["a", "b"]);
  });
});
