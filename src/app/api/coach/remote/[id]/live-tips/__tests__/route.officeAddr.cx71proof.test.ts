import { describe, it, expect, vi } from "vitest";

/**
 * Cross-exam round 71 (commit 769032bd0). The coarse per-address limit added before the sign-in (240 a minute) counts
 * SIGNED-IN requests too. CallLiveTips polls every 5 s (12 a minute per open live call page), so 21 signed-in people on
 * one office address, each well under their own 30-a-minute limit, exhaust the address bucket: the office's checks get
 * 429, which the page skips silently while live (a tip shows late or not at all). That is the shared-office bucket
 * supervisor round 69 removed, back at 20 tabs. The real rateLimit is used here (not mocked).
 */
const auth = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/api/resolveApiAuth", () => ({
  resolveApiAuth: vi.fn(async () => ({ userId: `rep${auth.n}`, companyId: "co1" })),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// The call is not found after the limits: a 404 is "got past every limit".
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => null) }));

import { GET as tipsGet } from "../route";

const ctx = { params: Promise.resolve({ id: "s1" }) };
const req = () => ({ headers: { get: (k: string) => (k.toLowerCase() === "x-real-ip" ? "198.51.100.20" : null) } }) as never;

describe("cross-exam round 71: an office of signed-in people on one address is not limited as one", () => {
  it("21 people polling a live call every 5 s for a minute are never told 429", async () => {
    const statuses: number[] = [];
    for (let poll = 0; poll < 12; poll++) {
      for (let person = 0; person < 21; person++) {
        auth.n = person;
        statuses.push((await tipsGet(req(), ctx)).status);
      }
    }
    expect(statuses.filter((s) => s === 429)).toEqual([]);
  });
});
