import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * runTranscriptRecoverySweep (cron review 2026-12-14). Pins:
 *   · candidates come from transcript_recovery_candidates (0534), which excludes healthy calls in SQL, so they can't
 *     fill the scan window;
 *   · a failed candidates read or migration-ledger read is readFailed, never an ordinary empty run.
 */
const st = vi.hoisted(() => ({
  ledger: { data: [{ name: "x" }], error: null } as { data: unknown; error: unknown },
  rpc: { data: [] as unknown[], error: null } as { data: unknown; error: unknown },
  rpcArgs: null as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "like", "eq"]) b[m] = () => b;
      b.limit = async () => st.ledger;
      return b;
    },
    rpc: async (_fn: string, args: unknown) => ((st.rpcArgs = args), st.rpc),
  }),
}));
vi.mock("../transcriptRecovery", async (orig) => ({
  ...(await orig<typeof import("../transcriptRecovery")>()),
  recoverSessionTranscript: vi.fn(async () => ({ status: "recovered" })),
}));

import { runTranscriptRecoverySweep } from "../transcriptRecoverySweep";

beforeEach(() => {
  st.ledger = { data: [{ name: "x" }], error: null };
  st.rpc = { data: [], error: null };
  st.rpcArgs = null;
});

describe("runTranscriptRecoverySweep", () => {
  it("asks the candidates function, scoped to the company when given", async () => {
    await runTranscriptRecoverySweep({ companyId: "co1", cap: 6 });
    expect(st.rpcArgs).toEqual({ p_limit: 200, p_company: "co1" });
  });
  it("a failed candidates read is readFailed, not an empty hour", async () => {
    st.rpc = { data: null, error: { message: "down" } };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runTranscriptRecoverySweep({ companyId: null, cap: 6 });
    err.mockRestore();
    expect(r.readFailed).toBe(true);
  });
  it("an unreadable migration ledger is readFailed; a missing migration is only waiting", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    st.ledger = { data: null, error: { message: "down" } };
    expect((await runTranscriptRecoverySweep({ companyId: null, cap: 6 })).readFailed).toBe(true);
    st.ledger = { data: [], error: null };
    const r = await runTranscriptRecoverySweep({ companyId: null, cap: 6 });
    expect(r.readFailed).toBeUndefined();
    expect(r.waitingForMigration).toBeTruthy();
    err.mockRestore();
  });
});
