import { describe, it, expect } from "vitest";
import { folderUsageCsv, usageReady, USAGE_COLUMNS } from "../libraryUsageReport";

const item = (o: Record<string, unknown> = {}) => ({
  folderName: "Objections", repName: "Ana", channel: "phone", clip: null, addedByName: "Mo", callStartedAt: "2026-12-01T10:00:00Z", heardBy: 2,
  callLabel: "Acme Plumbing", note: "private note", ...o,
});

describe("folder usage report (F12.9)", () => {
  it("allowed: one row per item with the screen's count, sorted by folder then most played", () => {
    const csv = folderUsageCsv([item({ folderName: "Pricing", heardBy: 1 }), item({ heardBy: 0 }), item({ heardBy: 5, clip: { title: "Price push" } })]);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe(USAGE_COLUMNS.join(","));
    expect(lines.slice(1)).toEqual([
      "Objections,Ana,phone,Clip: Price push,2026-12-01,Mo,5",
      "Objections,Ana,phone,Whole call,2026-12-01,Mo,0",
      "Pricing,Ana,phone,Whole call,2026-12-01,Mo,1",
    ]);
  });
  it("refused: the customer's label and notes never reach the file", () => {
    const csv = folderUsageCsv([item()]);
    expect(csv).not.toMatch(/Acme|private note/);
  });
  it("refused: a failed count read (null) is not downloadable as zeros", () => {
    expect(usageReady([item({ heardBy: null })])).toBe(false);
    expect(usageReady([])).toBe(false);
    expect(() => folderUsageCsv([item(), item({ heardBy: undefined })])).toThrow();
  });
  it("a folder or clip name starting with = is neutralised (formula-safe)", () => {
    const csv = folderUsageCsv([item({ folderName: "=HYPERLINK(1)" })]);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
  it("a call is dated on the company day, not the UTC day (review 2026-12-20)", () => {
    const evening = { folderName: "F", repName: null, channel: null, clip: null, addedByName: null, callStartedAt: "2026-12-08T02:00:00Z", heardBy: 1 };
    expect(folderUsageCsv([evening], "America/Los_Angeles")).toContain("2026-12-07");
    expect(folderUsageCsv([evening])).toContain("2026-12-08");
  });
});
