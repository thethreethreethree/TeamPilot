import { describe, it, expect } from "vitest";
import { openValueAt, valueWaterfall, type ProspectEvent } from "../pipelineChanges";

let id = 0;
const ev = (prospectId: string, kind: string, value: Record<string, unknown>, at: string): ProspectEvent => ({ prospectId, kind, value, at, id: ++id });
const FROM = "2026-12-07T00:00:00.000Z";
const TO = "2026-12-14T00:00:00.000Z";

const events: ProspectEvent[] = [
  // won: open 10k at start, won in the week
  ev("won", "stage", { status: "open" }, "2026-11-01T10:00:00Z"), ev("won", "amount", { amount: 10_000 }, "2026-11-01T10:00:01Z"),
  ev("won", "stage", { status: "won" }, "2026-12-09T10:00:00Z"),
  // lost: open 4k, lost
  ev("lost", "stage", { status: "open" }, "2026-11-02T10:00:00Z"), ev("lost", "amount", { amount: 4_000 }, "2026-11-02T10:00:01Z"),
  ev("lost", "stage", { status: "lost" }, "2026-12-10T10:00:00Z"),
  // raised: 2k → 5k; lowered: 8k → 6k
  ev("up", "stage", { status: "open" }, "2026-11-03T10:00:00Z"), ev("up", "amount", { amount: 2_000 }, "2026-11-03T10:00:01Z"), ev("up", "amount", { amount: 5_000 }, "2026-12-08T10:00:00Z"),
  ev("down", "stage", { status: "open" }, "2026-11-04T10:00:00Z"), ev("down", "amount", { amount: 8_000 }, "2026-11-04T10:00:01Z"), ev("down", "amount", { amount: 6_000 }, "2026-12-11T10:00:00Z"),
  // new: made in the week, 3k
  ev("new", "stage", { status: "open" }, "2026-12-08T09:00:00Z"), ev("new", "amount", { amount: 3_000 }, "2026-12-08T09:00:01Z"),
  // reopened: lost before, reopened at 7k
  ev("re", "stage", { status: "open" }, "2026-10-01T10:00:00Z"), ev("re", "amount", { amount: 7_000 }, "2026-10-01T10:00:01Z"), ev("re", "stage", { status: "lost" }, "2026-10-20T10:00:00Z"),
  ev("re", "stage", { status: "open" }, "2026-12-12T10:00:00Z"),
  // in and out: made and won inside the week
  ev("blip", "stage", { status: "open" }, "2026-12-09T09:00:00Z"), ev("blip", "amount", { amount: 9_000 }, "2026-12-09T09:00:01Z"), ev("blip", "stage", { status: "won" }, "2026-12-11T09:00:00Z"),
  // made after the week: not in it
  ev("later", "stage", { status: "open" }, "2026-12-15T10:00:00Z"),
];

describe("valueWaterfall (C-FCST-14)", () => {
  const w = valueWaterfall(events, FROM, TO);
  it("puts each deal's move in its step", () => {
    expect(w).toEqual({ start: 24_000, added: 10_000, won: 10_000, lost: 4_000, increased: 3_000, decreased: 2_000, end: 21_000, inAndOut: 1 });
  });
  it("adds up exactly, and its ends are openValueAt's", () => {
    expect(w.start + w.added - w.won - w.lost + w.increased - w.decreased).toBe(w.end);
    const [a, b] = openValueAt(events, [FROM, TO]);
    expect([w.start, w.end]).toEqual([a!.value, b!.value]);
  });
  it("is all zeros with no events", () => {
    expect(valueWaterfall([], FROM, TO)).toEqual({ start: 0, added: 0, won: 0, lost: 0, increased: 0, decreased: 0, end: 0, inAndOut: 0 });
  });
});
