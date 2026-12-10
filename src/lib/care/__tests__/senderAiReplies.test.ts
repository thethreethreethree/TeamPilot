import { describe, it, expect } from "vitest";
import { countSenderAiReplies } from "../senderAiReplies";

/**
 * The per-sender flood guard's count (care inbound email, 2026-12-10). Pinned: a sender with hundreds of threads is
 * counted 100 conversations a request (one request with every id fails past ~390 uuids, measured on production, and
 * the guard read 0); counting stops at the cap; a failed read is null, never 0.
 */
function fakeDb(opts: { convs: number; aiIn: Set<string>; failCount?: boolean }) {
  const sizes: number[] = [];
  const eqs: Array<[string, string, unknown]> = [];
  const convIds = Array.from({ length: opts.convs }, (_, i) => `c${String(i).padStart(4, "0")}`);
  const from = (t: string) => {
    let asked: string[] = [];
    let rangeFrom = 0;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "gte"]) q[m] = () => q;
    q.eq = (c: string, v: unknown) => {
      eqs.push([t, c, v]);
      return q;
    };
    q.in = (_c: string, v: string[]) => {
      asked = v;
      sizes.push(v.length);
      return q;
    };
    q.range = (f: number) => {
      rangeFrom = f;
      return q;
    };
    q.then = (res: (v: unknown) => unknown) => {
      if (t === "support_conversations") return res({ data: convIds.slice(rangeFrom, rangeFrom + 1000).map((id) => ({ id })), error: null });
      if (opts.failCount) return res({ count: null, error: { message: "boom" } });
      return res({ count: asked.filter((id) => opts.aiIn.has(id)).length, error: null });
    };
    return q;
  };
  return { db: { from } as never, sizes, eqs };
}

describe("countSenderAiReplies", () => {
  it("450 threads, AI replies only in the last ones: counted at most 100 ids a request, and they are found", async () => {
    const { db, sizes } = fakeDb({ convs: 450, aiIn: new Set(["c0440", "c0445", "c0449"]) });
    expect(await countSenderAiReplies(db, "co1", "cust", "2026-12-10T00:00:00Z", 10)).toBe(3);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(100);
  });
  it("stops counting once the cap is reached", async () => {
    const { db, sizes } = fakeDb({ convs: 450, aiIn: new Set(Array.from({ length: 450 }, (_, i) => `c${String(i).padStart(4, "0")}`)) });
    expect(await countSenderAiReplies(db, "co1", "cust", "2026-12-10T00:00:00Z", 50)).toBeGreaterThanOrEqual(50);
    expect(sizes).toHaveLength(1);
  });
  it("the service-role conversations read is pinned to the tenant and the customer", async () => {
    const { db, eqs } = fakeDb({ convs: 3, aiIn: new Set() });
    await countSenderAiReplies(db, "co1", "cust", "2026-12-10T00:00:00Z", 10);
    expect(eqs).toContainEqual(["support_conversations", "company_id", "co1"]);
    expect(eqs).toContainEqual(["support_conversations", "customer_id", "cust"]);
  });
  it("a failed count is null, never 0", async () => {
    const { db } = fakeDb({ convs: 3, aiIn: new Set(), failCount: true });
    expect(await countSenderAiReplies(db, "co1", "cust", "2026-12-10T00:00:00Z", 10)).toBeNull();
  });
});
