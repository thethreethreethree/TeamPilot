import { describe, it, expect } from "vitest";
import { loadProspectEvents } from "../prospectEvents";

/** The shared prospect-event reader: the resolved log, 100 ids a request, null on any failed read (never partial). */
function db(pages: Record<string, unknown[]>, failOn?: number) {
  const reads: Array<{ table: string; ids: string[] }> = [];
  let n = 0;
  return {
    reads,
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let ids: string[] = [];
      q.select = () => q;
      q.order = () => q;
      q.in = (_c: string, v: string[]) => ((ids = v), q);
      q.range = async (from: number) => {
        if (from > 0) return { data: [], error: null };
        reads.push({ table, ids });
        n += 1;
        if (failOn === n) return { data: null, error: { message: "boom" } };
        return { data: ids.flatMap((id) => (pages[id] ?? []) as unknown[]), error: null };
      };
      return q;
    },
  };
}

describe("loadProspectEvents", () => {
  it("reads the resolved log in chunks of 100 and maps each row", async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `p${i}`);
    const d = db({ p0: [{ id: 7, prospect_id: "p0", kind: "stage", value: { status: "open" }, created_at: "2026-12-01T00:00:00Z" }] });
    const evs = await loadProspectEvents(d as never, ids);
    expect(d.reads.map((r) => [r.table, r.ids.length])).toEqual([["remote_prospect_events_now", 100], ["remote_prospect_events_now", 50]]);
    expect(evs).toEqual([{ id: 7, prospectId: "p0", kind: "stage", value: { status: "open" }, at: "2026-12-01T00:00:00Z" }]);
  });
  it("any failed chunk is null, and no ids reads nothing", async () => {
    expect(await loadProspectEvents(db({}, 2) as never, Array.from({ length: 150 }, (_, i) => `p${i}`))).toBeNull();
    const d = db({});
    expect(await loadProspectEvents(d as never, [])).toEqual([]);
    expect(d.reads).toEqual([]);
  });
});
