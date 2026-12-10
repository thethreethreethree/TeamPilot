import { describe, it, expect } from "vitest";
// @ts-expect-error — a plain .mjs script, typed by its JSDoc
import { healthProblems } from "../smoke/health-watch.mjs";

// 2026-12-09: the scheduled production health watch. Each check must fail on its own fault and pass a healthy answer.
const healthy = () => ({
  status: "ok",
  backend: { supabase: { reachable: true }, quota: { fileStorage: { level: "ok", pctUsed: 55.4 }, database: { level: "ok", pctUsed: 11.9 } } },
  capabilities: { llmReady: true, transcription: true, scheduledJobs: true },
  build: { commitShort: "afb0566" },
});

describe("healthProblems", () => {
  it("passes a healthy answer", () => {
    expect(healthProblems(200, healthy())).toEqual([]);
  });
  it("passes a quota the probe could not read (unknown is not a fault)", () => {
    const b = healthy();
    b.backend.quota.fileStorage.level = "unknown";
    expect(healthProblems(200, b)).toEqual([]);
  });
  it.each([
    ["a non-200", (b: ReturnType<typeof healthy>) => b, 503, /HTTP 503/],
    ["degraded", (b: ReturnType<typeof healthy>) => ({ ...b, status: "degraded" }), 200, /overall status is "degraded"/],
    ["database down", (b: ReturnType<typeof healthy>) => ({ ...b, backend: { ...b.backend, supabase: { reachable: false } } }), 200, /database is not reachable/],
    ["AI off", (b: ReturnType<typeof healthy>) => ({ ...b, capabilities: { ...b.capabilities, llmReady: false } }), 200, /AI provider/],
    ["transcription off", (b: ReturnType<typeof healthy>) => ({ ...b, capabilities: { ...b.capabilities, transcription: false } }), 200, /transcription/],
    ["cron off", (b: ReturnType<typeof healthy>) => ({ ...b, capabilities: { ...b.capabilities, scheduledJobs: false } }), 200, /scheduled jobs/],
    [
      "storage at warn",
      (b: ReturnType<typeof healthy>) => ({ ...b, backend: { ...b.backend, quota: { ...b.backend.quota, fileStorage: { level: "warn", pctUsed: 71.4 } } } }),
      200,
      /fileStorage quota is at "warn" \(71.4% used\)/,
    ],
  ] as const)("flags %s", (_n, make, status, re) => {
    const problems = healthProblems(status, make(healthy()));
    expect(problems.join("\n")).toMatch(re);
  });
  it("flags a body that is not JSON", () => {
    expect(healthProblems(502, null)).toEqual(["/api/health answered HTTP 502", "/api/health did not answer JSON"]);
  });
});
