import { describe, it, expect, vi, beforeEach } from "vitest";
import { forgetRedactionSetting, healthRedactionForStorage, healthRedactionOn } from "../redactionSettings";

/** Health-detail redaction setting (0404). Pinned: the latest row wins, none is off; a line being stored when the setting can't be read is redacted; only answers are cached. */
const db = (rows: unknown[] | null, error: unknown = null) => {
  const calls = { n: 0 };
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.limit = async () => (calls.n++, { data: rows, error });
  return { client: { from: () => q } as never, calls };
};
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const c of ["co1", "co2", "co3"]) forgetRedactionSetting(c);
});
describe("health redaction setting", () => {
  it("none is off; the latest row wins", async () => {
    expect(await healthRedactionOn(db([]).client, "co1")).toBe(false);
    expect(await healthRedactionOn(db([{ health_details: true }]).client, "co1")).toBe(true);
  });
  it("storing a line: unreadable → redacted, and not cached", async () => {
    const bad = db(null, { message: "down" });
    expect(await healthRedactionForStorage(bad.client, "co2")).toBe(true);
    const good = db([{ health_details: false }]);
    expect(await healthRedactionForStorage(good.client, "co2")).toBe(false);
  });
  it("storing a line: no company known → redacted", async () => {
    expect(await healthRedactionForStorage(db([]).client, null)).toBe(true);
  });
  it("an answer is cached; forgetting it reads the new setting", async () => {
    const a = db([{ health_details: true }]);
    await healthRedactionForStorage(a.client, "co3");
    await healthRedactionForStorage(a.client, "co3");
    expect(a.calls.n).toBe(1);
    forgetRedactionSetting("co3");
    await healthRedactionForStorage(a.client, "co3");
    expect(a.calls.n).toBe(2);
  });
});
