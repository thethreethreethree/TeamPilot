import { describe, it, expect } from "vitest";
import { isRefusedTimezone, isValidTz } from "../settings";

/**
 * The company time zone check, shared by the settings, schedule settings and redeem routes and by every read of a
 * stored zone (2026-12-24). Named zones only: Intl also takes "+05:30", which Postgres AT TIME ZONE reads with the sign
 * flipped, and "+0530", which Postgres rejects, so the app's day and the database's day would part ways.
 */
describe("isValidTz", () => {
  it.each(["UTC", "America/Chicago", "Asia/Hong_Kong", "Europe/Berlin", "America/Argentina/Buenos_Aires", "Etc/GMT+5", "EST5EDT", "Asia/Calcutta", "US/Central"])(
    "accepts the named zone %s",
    (tz) => expect(isValidTz(tz)).toBe(true),
  );
  it.each(["+05:30", "-08:00", "+0530", "Mars/Base", "", " America/Chicago", "America/Chicago; drop", "A".repeat(81)])(
    "refuses %j",
    (tz) => expect(isValidTz(tz)).toBe(false),
  );
  it("refuses a non-string", () => {
    for (const v of [null, undefined, 42, {}, ["UTC"]]) expect(isValidTz(v)).toBe(false);
  });
});

describe("isRefusedTimezone", () => {
  it("is the trigger's refusal only: its code and its message", () => {
    expect(isRefusedTimezone({ code: "22023", message: "Not a valid time zone: use a named zone such as America/New_York" })).toBe(true);
    expect(isRefusedTimezone({ code: "22023", message: "time zone \"x\" not recognized" })).toBe(false);
    expect(isRefusedTimezone({ code: "P0001", message: "Not a valid time zone" })).toBe(false);
    expect(isRefusedTimezone(null)).toBe(false);
  });
});
