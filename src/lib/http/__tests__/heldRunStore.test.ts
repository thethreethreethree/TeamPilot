// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { clearHold, readHolds, saveHold } from "../heldRunStore";

/** Held paid runs kept in this tab across a reload (review round 49): per scope, timed, and never a broken read. */
afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("heldRunStore", () => {
  it("keeps a hold per scope and key until its time, with busy and stopped", () => {
    saveHold("a", "k1", { endsAt: 2_000, stopped: true }, 1_000);
    saveHold("a", "k2", { endsAt: 3_000, busy: true }, 1_000);
    saveHold("b", "k1", { endsAt: 5_000 }, 1_000);
    expect(readHolds("a", 1_500)).toEqual({ k1: { endsAt: 2_000, stopped: true }, k2: { endsAt: 3_000, busy: true } });
    expect(readHolds("b", 1_500)).toEqual({ k1: { endsAt: 5_000 } });
  });
  it("a hold whose time has passed is dropped from storage on the next read", () => {
    saveHold("a", "k1", { endsAt: 2_000 }, 1_000);
    saveHold("a", "k2", { endsAt: 9_000 }, 1_000);
    expect(readHolds("a", 2_000)).toEqual({ k2: { endsAt: 9_000 } });
    expect(JSON.parse(window.sessionStorage.getItem("elostate-held-run:a")!)).toEqual({ k2: { endsAt: 9_000 } });
  });
  it("clearing the last hold removes the scope's entry", () => {
    saveHold("a", "k1", { endsAt: 9_000 }, 1_000);
    clearHold("a", "k1", 1_000);
    expect(window.sessionStorage.getItem("elostate-held-run:a")).toBeNull();
  });
  it("broken or foreign stored data reads as no holds, never a throw", () => {
    window.sessionStorage.setItem("elostate-held-run:a", "{not json");
    expect(readHolds("a", 0)).toEqual({});
    window.sessionStorage.setItem("elostate-held-run:a", JSON.stringify({ k1: { endsAt: "soon" }, k2: null, k3: { endsAt: 50, busy: "yes" } }));
    expect(readHolds("a", 0)).toEqual({ k3: { endsAt: 50 } });
  });
  it("storage that throws keeps working in memory: reads are empty and writes are no-ops", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("QuotaExceeded"); });
    expect(() => saveHold("a", "k1", { endsAt: 9_000 }, 1_000)).not.toThrow();
    expect(readHolds("a", 1_000)).toEqual({});
  });
});
