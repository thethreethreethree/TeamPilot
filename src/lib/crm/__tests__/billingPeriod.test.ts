import { describe, it, expect, afterEach } from "vitest";
import { billingPeriodLabel } from "@/lib/crm/billingPeriod";

/** CRM invoice periods are UTC midnights and read as the dates they were written for, in any viewer zone (2026-12-24). */
const realTZ = process.env.TZ;
afterEach(() => {
  // Unset stays unset: assigning undefined to process.env writes the string "undefined".
  if (realTZ === undefined) delete process.env.TZ;
  else process.env.TZ = realTZ;
});

describe("billingPeriodLabel", () => {
  it("a Dec 1 → Jan 1 period reads Dec 1 → Jan 1 west of Greenwich", () => {
    process.env.TZ = "America/Los_Angeles";
    const label = billingPeriodLabel("2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z");
    expect(label).toBe(`${new Date(Date.UTC(2026, 11, 1, 12)).toLocaleDateString(undefined, { timeZone: "UTC" })} → ${new Date(Date.UTC(2027, 0, 1, 12)).toLocaleDateString(undefined, { timeZone: "UTC" })}`);
    expect(label).toMatch(/12\/1\/2026|1\/12\/2026|2026-12-01|01\/12\/2026|1\.12\.2026/);
    expect(label).not.toMatch(/30/);
  });

  it("an unreadable date is a dash, not Invalid Date", () => {
    expect(billingPeriodLabel("not a date", "2027-01-01T00:00:00.000Z").startsWith("— → ")).toBe(true);
  });
});
