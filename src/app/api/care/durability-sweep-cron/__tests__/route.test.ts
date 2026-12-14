import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * GET /api/care/durability-sweep-cron — a public Vercel Cron endpoint. Previously untested.
 * Pins the CRON_SECRET auth gate: 503 when the secret is unset, and 401 on a wrong or absent Bearer — a
 * public URL that must NOT be triggerable by anyone. A regression dropping the gate would expose the sweep.
 * constantTimeEqual is the real primitive; the sweep is mocked so the gate is tested in isolation.
 */
vi.mock("@/lib/care/durabilitySweep", () => ({ sweepDurabilityChecks: vi.fn(async () => ({ ok: true, scanned: 0 })) }));

import { GET } from "../route";
import { sweepDurabilityChecks } from "@/lib/care/durabilitySweep";

const req = (authHeader?: string) =>
  ({
    headers: { get: (k: string) => (k.toLowerCase() === "authorization" ? (authHeader ?? null) : null) },
  }) as unknown as Parameters<typeof GET>[0];

const OLD = process.env.CRON_SECRET;
afterEach(() => {
  if (OLD === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = OLD;
  vi.clearAllMocks();
});

describe("GET /api/care/durability-sweep-cron — CRON_SECRET gate", () => {
  it("503 when CRON_SECRET is unset — the cron stays disabled until configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer anything"))).status).toBe(503);
  });

  it("401 on a wrong or absent Bearer token — not triggerable by anyone", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    expect((await GET(req(undefined))).status).toBe(401);
  });

  it("200 on the correct Bearer token — the sweep runs", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await GET(req("Bearer s3cret"))).status).toBe(200);
  });

  it("500 when a notice failed — the run is not reported as fine (review 2026-12-14)", async () => {
    process.env.CRON_SECRET = "s3cret";
    (sweepDurabilityChecks as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, scanned: 2, failed: 1 });
    expect((await GET(req("Bearer s3cret"))).status).toBe(500);
  });
});
