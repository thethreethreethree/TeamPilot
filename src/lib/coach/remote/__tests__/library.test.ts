import { describe, it, expect } from "vitest";
import { canPlay, reusableItem, shareBySession, SnippetError, validateSnippet } from "../library";

describe("validateSnippet", () => {
  it("accepts a ≥1 s whole-ms stretch inside the recording", () => {
    expect(() => validateSnippet(1000, 2000, 10_000)).not.toThrow();
    expect(() => validateSnippet(1000, 2000, null)).not.toThrow();
  });
  it("refuses short, negative, fractional or past-the-end clips", () => {
    for (const [a, b] of [[0, 999], [-1, 2000], [0.5, 2000], [0, 11_000]] as const) {
      expect(() => validateSnippet(a, b, 10_000)).toThrow(SnippetError);
    }
  });
});

describe("canPlay", () => {
  it("rep and their managers always; peers only from a company folder with consent", () => {
    expect(canPlay({ viewerIsRep: true, viewerCanViewRep: false, inCompanyFolder: false, shareable: false })).toBe(true);
    expect(canPlay({ viewerIsRep: false, viewerCanViewRep: true, inCompanyFolder: true, shareable: false })).toBe(true);
    expect(canPlay({ viewerIsRep: false, viewerCanViewRep: false, inCompanyFolder: true, shareable: false })).toBe(false);
    expect(canPlay({ viewerIsRep: false, viewerCanViewRep: false, inCompanyFolder: false, shareable: true })).toBe(false);
    expect(canPlay({ viewerIsRep: false, viewerCanViewRep: false, inCompanyFolder: true, shareable: true })).toBe(true);
  });
});

describe("shareBySession — shareState's verdict per call", () => {
  const admin = (pitches: unknown[], events: unknown[]) =>
    ({
      from: (t: string) => {
        const b: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "order", "range"]) b[m] = () => b;
        b.then = (res: (v: unknown) => unknown) => res({ data: t === "pitch_scores" ? pitches : events, error: null });
        return b;
      },
    }) as never;
  it("granted then revoked → not shareable; granted → shareable; never asked → not shareable", async () => {
    const m = await shareBySession(
      admin(
        [{ id: "p1", session_id: "s1" }, { id: "p2", session_id: "s2" }],
        [
          { pitch_id: "p1", kind: "granted", actor_id: "r", note: null, created_at: "2026-11-01T00:00:00Z" },
          { pitch_id: "p1", kind: "revoked", actor_id: "r", note: null, created_at: "2026-11-02T00:00:00Z" },
          { pitch_id: "p2", kind: "granted", actor_id: "r", note: null, created_at: "2026-11-01T00:00:00Z" },
        ],
      ),
      "co1",
      ["s1", "s2", "s3"],
    );
    expect(m.get("s1")?.share.shareable).toBe(false);
    expect(m.get("s2")?.share.shareable).toBe(true);
    expect(m.get("s3")).toMatchObject({ pitchId: null, share: { shareable: false } });
  });
  it("a failed read throws, never 'nobody approved' (review 2026-12-15)", async () => {
    const failing = (table: string) =>
      ({
        from: (t: string) => {
          const b: Record<string, unknown> = {};
          for (const m of ["select", "eq", "in", "order", "range"]) b[m] = () => b;
          b.then = (res: (v: unknown) => unknown) =>
            res(t === table ? { data: null, error: { message: "boom" } } : { data: t === "pitch_scores" ? [{ id: "p1", session_id: "s1" }] : [], error: null });
          return b;
        },
      }) as never;
    await expect(shareBySession(failing("pitch_scores"), "co1", ["s1"])).rejects.toThrow(/pitch read failed/);
    await expect(shareBySession(failing("recording_share_events"), "co1", ["s1"])).rejects.toThrow(/share read failed/);
  });
});

describe("shareBySession — many share events (2026-12-10)", () => {
  it("a revoke past the first 1000 events still wins: the call is not playable", async () => {
    const events = [
      { pitch_id: "p1", kind: "granted", actor_id: "r", note: null, created_at: "2026-10-01T00:00:00Z" },
      ...Array.from({ length: 1100 }, (_, i) => ({ pitch_id: "p1", kind: "requested", actor_id: "m", note: null, created_at: new Date(Date.UTC(2026, 9, 2) + i * 1000).toISOString() })),
      { pitch_id: "p1", kind: "revoked", actor_id: "r", note: null, created_at: "2026-11-02T00:00:00Z" },
    ];
    const admin = {
      from: (t: string) => {
        let from = 0;
        const b: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "order"]) b[m] = () => b;
        b.range = (f: number) => {
          from = f;
          return b;
        };
        // The database answers at most 1000 rows a request, like PostgREST.
        b.then = (res: (v: unknown) => unknown) =>
          res({ data: t === "pitch_scores" ? [{ id: "p1", session_id: "s1" }] : events.slice(from, from + 1000), error: null });
        return b;
      },
    } as never;
    const m = await shareBySession(admin, "co1", ["s1"]);
    expect(m.get("s1")?.share.shareable).toBe(false);
  });
});

describe("archivedFolderIds (0346)", () => {
  it("the latest event per folder wins", async () => {
    const { archivedFolderIds } = await import("../library");
    expect([...archivedFolderIds([
      { id: 1, folder_id: "a", kind: "archive" },
      { id: 3, folder_id: "a", kind: "restore" },
      { id: 2, folder_id: "b", kind: "archive" },
      { id: 4, folder_id: "c", kind: "restore" },
    ])]).toEqual(["b"]);
  });
  it("a move (0360) is neither archive nor restore: an archived folder that moves stays archived", async () => {
    const { archivedFolderIds } = await import("../library");
    expect([...archivedFolderIds([
      { id: 1, folder_id: "a", kind: "archive" },
      { id: 2, folder_id: "a", kind: "move" },
    ])]).toEqual(["a"]);
  });
});

import { folderPathParts, FolderPathError, folderPaths, underArchived } from "../library";

describe("nested folders (0353, F12.6)", () => {
  const F = [
    { id: "a", parent_id: null, name: "Objections" },
    { id: "b", parent_id: "a", name: "Pricing" },
    { id: "c", parent_id: "b", name: "Spectrum" },
    { id: "d", parent_id: null, name: "Openers" },
  ];
  it("parses a path: trimmed, spaces collapsed, empty levels dropped; at most 3 levels, 60 characters each", () => {
    expect(folderPathParts("  Objections /  Pricing  //")).toEqual(["Objections", "Pricing"]);
    expect(() => folderPathParts("a/b/c/d")).toThrow(FolderPathError);
    expect(() => folderPathParts(" / ")).toThrow(FolderPathError);
    expect(() => folderPathParts("x".repeat(61))).toThrow(FolderPathError);
  });
  it("names each folder by its full path", () => {
    expect(Object.fromEntries(folderPaths(F))).toEqual({ a: "Objections", b: "Objections / Pricing", c: "Objections / Pricing / Spectrum", d: "Openers" });
  });
  it("archiving a folder hides everything inside it, not its siblings", () => {
    expect([...underArchived(F, new Set(["a"]))].sort()).toEqual(["b", "c"]);
    expect([...underArchived(F, new Set(["b"]))]).toEqual(["c"]);
    expect([...underArchived(F, new Set(["d"]))]).toEqual([]);
  });
});

describe("reusableItem", () => {
  const i = (id: string, note: string | null, created_at: string) => ({ id, note, created_at });
  it("the oldest live item for the call, when the add brings no note", () => {
    expect(reusableItem([i("b", null, "2026-12-02"), i("a", "x", "2026-12-01")], new Set(), null)).toBe("a");
  });
  it("skips removed items; none live means insert", () => {
    expect(reusableItem([i("a", null, "2026-12-01"), i("b", null, "2026-12-02")], new Set(["a"]), null)).toBe("b");
    expect(reusableItem([i("a", null, "2026-12-01")], new Set(["a"]), null)).toBeNull();
    expect(reusableItem([], new Set(), null)).toBeNull();
  });
  it("a note: reused only where the same note is already there; a different note is kept as its own item", () => {
    expect(reusableItem([i("a", null, "2026-12-01"), i("b", "for Friday", "2026-12-02")], new Set(), "for Friday")).toBe("b");
    expect(reusableItem([i("a", null, "2026-12-01")], new Set(), "for Friday")).toBeNull();
  });
});
