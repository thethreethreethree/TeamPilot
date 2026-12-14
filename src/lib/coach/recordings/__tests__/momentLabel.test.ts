import { describe, it, expect, afterEach } from "vitest";
import { momentLabel } from "../momentLabel";
import { keyMoments } from "../keyMoments";

/** Review 2026-12-15: a comment's date was written by the server in UTC, so a US-evening note read as the next day. */
const tz = process.env.TZ;
afterEach(() => { process.env.TZ = tz; });

describe("momentLabel", () => {
  it("dates a comment on the viewer's day", () => {
    process.env.TZ = "America/New_York";
    const label = momentLabel({ label: "Comment", createdAt: "2026-12-15T01:30:00Z" });
    expect(label).toMatch(/^Comment · Dec 14, 2026$/);
  });
  it("a moment without an instant keeps its label", () => {
    expect(momentLabel({ label: "Opening" })).toBe("Opening");
  });
  it("keyMoments carries a comment's instant through to the screen", () => {
    const [m] = keyMoments({ elements: [], events: [], comments: [{ id: "c1", timestampS: 4, body: "x", authorLabel: "Comment", createdAt: "2026-12-15T01:30:00Z" }] });
    expect(m).toMatchObject({ kind: "comment", label: "Comment", createdAt: "2026-12-15T01:30:00Z" });
  });
});
