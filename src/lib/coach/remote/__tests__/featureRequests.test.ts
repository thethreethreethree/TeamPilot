import { describe, expect, it } from "vitest";
import { groupRequests, titleKey } from "../featureRequests";

const row = (id: number, sessionId: string, title: string, createdAt: string) => ({ id, sessionId, seq: id, atMs: id * 1000, title, actorId: "u", createdAt });

describe("feature requests (0488; C-CI-81)", () => {
  it("groups by the words as written (case and spaces ignored), most calls first, erased counted not shown", () => {
    const r = groupRequests([
      row(1, "s1", "Bulk export", "2026-12-01T00:00:00Z"),
      row(2, "s2", " bulk  EXPORT ", "2026-12-05T00:00:00Z"),
      row(3, "s2", "Bulk export", "2026-12-06T00:00:00Z"),
      row(4, "s3", "Dark mode", "2026-12-07T00:00:00Z"),
      row(5, "s4", "[erased]", "2026-12-08T00:00:00Z"),
      row(6, "s5", "Export to CSV", "2026-12-02T00:00:00Z"),
    ]);
    expect(r.erased).toBe(1);
    expect(r.groups.map((g) => [g.title, g.calls, g.count])).toEqual([["Bulk export", 2, 3], ["Dark mode", 1, 1], ["Export to CSV", 1, 1]]);
    expect(r.groups[0]!.latest).toBe("2026-12-06T00:00:00Z");
    expect(r.groups[0]!.moments.map((m) => m.seq)).toEqual([3, 2, 1]);
  });
  it("keeps the newest 10 moments; the key ignores case and spacing only", () => {
    const many = Array.from({ length: 12 }, (_, i) => row(i + 1, `s${i}`, "SSO", `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00Z`));
    expect(groupRequests(many).groups[0]!.moments).toHaveLength(10);
    expect(titleKey("  Single  Sign-On ")).toBe("single sign-on");
    expect(titleKey("SSO")).not.toBe(titleKey("Single sign-on"));
  });
});
