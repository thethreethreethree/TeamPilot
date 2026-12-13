import { describe, it, expect } from "vitest";
import { currentTranscriptVersions, onCurrentVersion } from "../currentBriefs";

function db(versions: Record<string, number | "fail">) {
  return {
    from: () => {
      let sid = "";
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (_c: string, v: string) => ((sid = v), b);
      b.limit = async () => {
        const v = versions[sid];
        if (v === "fail") return { data: null, error: { message: "boom" } };
        return { data: v === undefined ? [] : [{ version: v }], error: null };
      };
      return b;
    },
  } as never;
}

describe("current transcript version per call", () => {
  it("reads each call's highest version; a call with no transcript has none", async () => {
    const m = await currentTranscriptVersions(db({ a: 3, b: 1 }), ["a", "b", "c"]);
    expect(m && [...m.entries()]).toEqual([["a", 3], ["b", 1]]);
  });

  it("a failed read is null, never an empty map", async () => {
    expect(await currentTranscriptVersions(db({ a: 3, b: "fail" }), ["a", "b"])).toBeNull();
  });

  it("keeps only rows on the current version", () => {
    const rows = [
      { session_id: "a", transcript_version: 2, k: "pre-trim" },
      { session_id: "a", transcript_version: 3, k: "current" },
      { session_id: "c", transcript_version: 1, k: "no transcript" },
    ];
    expect(onCurrentVersion(rows, new Map([["a", 3]])).map((r) => r.k)).toEqual(["current"]);
  });
});
