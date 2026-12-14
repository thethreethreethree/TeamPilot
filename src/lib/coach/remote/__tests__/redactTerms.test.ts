import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseRedactionTerms, redactTerms, transcriptTextForStorage, TERM_REMOVED, REDACTED } from "../redact";

/**
 * Custom redaction terms (0474; Gong C-SEC-15). Pinned:
 *   · parseRedactionTerms cleans and checks what rss_valid_redaction_terms checks;
 *   · redactTerms removes whole words in any case and any spacing, longest first, and treats a term as text — never a
 *     pattern — so a term can't break or hang the writer; a long line stays fast;
 *   · transcriptTextForStorage removes terms before health details and numbers;
 *   · redactionForStorage: a failed terms read uses the last list read, and with none says so and stores without.
 */
describe("parseRedactionTerms", () => {
  it("one per line or a list; spaces collapsed; empties and repeats (any case) dropped", () => {
    expect(parseRedactionTerms(" Project   Falcon \n\nACME\nacme\r\nOrderHub ")).toEqual({ ok: true, terms: ["Project Falcon", "ACME", "OrderHub"] });
    expect(parseRedactionTerms(["AT&T", "O'Brien Co.", "Café Noir", "X-7"])).toEqual({ ok: true, terms: ["AT&T", "O'Brien Co.", "Café Noir", "X-7"] });
    expect(parseRedactionTerms("")).toEqual({ ok: true, terms: [] });
  });
  it.each([
    ["x", /2 to 60/],
    ["y".repeat(61), /2 to 60/],
    ["a*b", /only letters/],
    ["(group)", /only letters/],
    ["-lead", /only letters/],
    [Array.from({ length: 101 }, (_, i) => `term${i}`), /At most 100/],
    [[1], /must be text/],
    [{ a: 1 }, /as a list/],
  ] as Array<[unknown, RegExp]>)("refuses %j", (raw, why) => {
    const r = parseRedactionTerms(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(why);
  });
});

describe("redactTerms", () => {
  it("whole words, any case, any spacing; not inside a longer word", () => {
    expect(redactTerms("We moved Acme to ACME cloud, not Acmeville.", ["acme"])).toBe(`We moved ${TERM_REMOVED} to ${TERM_REMOVED} cloud, not Acmeville.`);
    expect(redactTerms("about project\n  falcon today", ["Project Falcon"])).toBe(`about ${TERM_REMOVED} today`);
  });
  it("longest first: the phrase goes whole, not leaving half of it", () => {
    expect(redactTerms("Acme Cloud and Acme", ["Acme", "Acme Cloud"])).toBe(`${TERM_REMOVED} and ${TERM_REMOVED}`);
  });
  it("a term is text, never a pattern: dots and ampersands are literal", () => {
    expect(redactTerms("AT&T and ATxT", ["AT&T"])).toBe(`${TERM_REMOVED} and ATxT`);
    expect(redactTerms("Acme Co. and Acme Cox", ["Acme Co."])).toBe(`${TERM_REMOVED} and Acme Cox`);
    expect(redactTerms("v1.2 and v152", ["v1.2"])).toBe(`${TERM_REMOVED} and v152`);
  });
  it("letters beyond English count as word characters", () => {
    expect(redactTerms("Café Noir, CaféNoirs", ["café noir"])).toBe(`${TERM_REMOVED}, CaféNoirs`);
  });
  it("no terms, no change; a long line stays fast", () => {
    expect(redactTerms("Acme", [])).toBe("Acme");
    const terms = Array.from({ length: 100 }, (_, i) => `word${i} part${i}`);
    const line = "a ".repeat(20_000) + "word99 part99";
    const t = performance.now();
    expect(redactTerms(line, terms).endsWith(TERM_REMOVED)).toBe(true);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("transcriptTextForStorage with terms", () => {
  it("terms first, then health, then numbers", () => {
    expect(transcriptTextForStorage("Order X-7 4111 1111 1111 1111 on March 3rd 1985", { health: true, terms: ["X-7"] })).toBe(`Order ${TERM_REMOVED} ${REDACTED} on [date removed]`);
    expect(transcriptTextForStorage("Project Falcon 4111 1111 1111 1111", { health: false, terms: [] })).toBe(`Project Falcon ${REDACTED}`);
  });
});

describe("redactionForStorage", () => {
  const db = (terms: () => unknown) => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.order = () => q;
      q.limit = async () => (t === "company_redaction_terms" ? (terms() as object) : { data: [{ health_details: false }], error: null });
      return q;
    },
  });
  beforeEach(() => vi.resetModules());
  it("reads the latest list; a later failed read keeps the last list", async () => {
    const { redactionForStorage, forgetRedactionSetting } = await import("../redactionSettings");
    expect(await redactionForStorage(db(() => ({ data: [{ terms: ["Falcon"] }], error: null })) as never, "co1")).toEqual({ health: false, terms: ["Falcon"] });
    forgetRedactionSetting("co1"); // a settings save: the next line reads again…
    expect((await redactionForStorage(db(() => ({ data: [{ terms: ["Falcon", "Acme"] }], error: null })) as never, "co1")).terms).toEqual(["Falcon", "Acme"]);
    forgetRedactionSetting("co1");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    // …and if that read fails, the last list still applies — never "no terms".
    expect((await redactionForStorage(db(() => ({ data: null, error: { message: "down" } })) as never, "co1")).terms).toEqual(["Falcon", "Acme"]);
    err.mockRestore();
  });
  it("a failed read after an earlier one in the minute's past keeps the list read", async () => {
    vi.useFakeTimers();
    try {
      const { redactionForStorage } = await import("../redactionSettings");
      await redactionForStorage(db(() => ({ data: [{ terms: ["Falcon"] }], error: null })) as never, "co2");
      vi.advanceTimersByTime(61_000);
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      expect((await redactionForStorage(db(() => ({ data: null, error: { message: "down" } })) as never, "co2")).terms).toEqual(["Falcon"]);
      expect(err.mock.calls.some((c) => String(c[0]).includes("using the last list read"))).toBe(true);
      err.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
  it("no list ever read and the read fails: stored without terms, said loudly", async () => {
    const { redactionForStorage } = await import("../redactionSettings");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await redactionForStorage(db(() => ({ data: null, error: { message: "down" } })) as never, "co3")).terms).toEqual([]);
    expect(err.mock.calls.some((c) => String(c[0]).includes("NO list read yet"))).toBe(true);
    err.mockRestore();
  });
  it("strict (a caller that can retry): no list ever read and the read fails → throws, never stores without terms", async () => {
    const { redactionForStorage } = await import("../redactionSettings");
    await expect(redactionForStorage(db(() => ({ data: null, error: { message: "down" } })) as never, "co4", { strict: true })).rejects.toThrow(/terms unreadable/);
    // …and with a list already read, strict still uses it.
    await redactionForStorage(db(() => ({ data: [{ terms: ["Falcon"] }], error: null })) as never, "co5", { strict: true });
    const { forgetRedactionSetting } = await import("../redactionSettings");
    forgetRedactionSetting("co5");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await redactionForStorage(db(() => ({ data: null, error: { message: "down" } })) as never, "co5", { strict: true })).terms).toEqual(["Falcon"]);
    err.mockRestore();
  });
});
