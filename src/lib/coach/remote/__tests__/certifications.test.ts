import { describe, it, expect } from "vitest";
import { certificationsOf, certifiedByRep } from "../certifications";

/**
 * C-ENAB-25: certified by the first attempt the server marked passed (never re-derived from the score); no pass mark
 * certifies nothing; failed attempts don't; newest first; grouped per rep.
 */
const a = (id: string, repId: string, passScore: number | null, attempts: Array<{ score: number; passed: boolean | null; createdAt: string }>) => ({ id, repId, repName: repId.toUpperCase(), scenario: { title: `Scenario ${id}`, difficulty: "advanced", pass_score: passScore }, attempts });

describe("certificationsOf", () => {
  it("the first passing attempt certifies, with its score and date; the recorded verdict decides, not the score", () => {
    const certs = certificationsOf([
      a("x", "r1", 70, [{ score: 90, passed: true, createdAt: "2026-12-05T00:00:00Z" }, { score: 60, passed: false, createdAt: "2026-12-01T00:00:00Z" }, { score: 75, passed: true, createdAt: "2026-12-03T00:00:00Z" }]),
      // A high score whose attempt was recorded as not passed does not certify (the verdict, not the number).
      a("y", "r1", 70, [{ score: 95, passed: false, createdAt: "2026-12-02T00:00:00Z" }]),
      a("z", "r2", null, [{ score: 99, passed: null, createdAt: "2026-12-02T00:00:00Z" }]),
      a("w", "r2", 50, [{ score: 55, passed: true, createdAt: "2026-12-08T00:00:00Z" }]),
      { id: "v", scenario: null, attempts: [] },
    ]);
    expect(certs.map((c) => [c.assignmentId, c.score, c.certifiedAt.slice(0, 10)])).toEqual([["w", 55, "2026-12-08"], ["x", 75, "2026-12-03"]]);
    expect(certs[1]).toMatchObject({ passScore: 70, difficulty: "advanced", repId: "r1", title: "Scenario x" });
  });
  it("groups per rep, most certified first; none means not listed", () => {
    const certs = certificationsOf([
      a("x", "r1", 70, [{ score: 80, passed: true, createdAt: "2026-12-01T00:00:00Z" }]),
      a("y", "r2", 70, [{ score: 80, passed: true, createdAt: "2026-12-02T00:00:00Z" }]),
      a("z", "r2", 70, [{ score: 80, passed: true, createdAt: "2026-12-03T00:00:00Z" }]),
      a("q", "r3", 70, [{ score: 10, passed: false, createdAt: "2026-12-03T00:00:00Z" }]),
    ]);
    expect(certifiedByRep(certs).map((g) => [g.repId, g.certs.length])).toEqual([["r2", 2], ["r1", 1]]);
  });
});
