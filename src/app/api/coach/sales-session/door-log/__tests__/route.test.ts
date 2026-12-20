import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Door Log write-endpoint contract — the GATE for the F1 offline-idempotency fix (audit 2026-08-18) and
 * the F3 storagePath-binding fix. The build prompt's spec 5.3 required this test; it was the missing gate that
 * let F1 (pitch lost on a partial-failure retry) ship.
 *
 * F1: a PITCH write whose knock DEDUPES must STILL create the pitch (the partial-failure repair path) —
 * never short-circuit on the dedupe before the pitch write.
 * F3: a pitch storagePath not prefixed by the caller's company is rejected (the service-role worker
 * downloads it, so an unvalidated path is a client-controlled read).
 */
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => void) => fn(), // run the fire-and-forget kick inline so it doesn't dangle
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/validate", () => ({ readBody: async (req: { json: () => Promise<unknown> }) => req.json() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/storage/assets", () => ({ createSignedUploadTarget: vi.fn() }));
vi.mock("@/lib/coach/doorlog/worker", () => ({ processPitch: vi.fn(async () => {}) }));
vi.mock("@/lib/data/doorlog", () => ({
  createKnock: vi.fn(),
  createPitch: vi.fn(),
  getKpiForDay: vi.fn(async () => []),
  undoKnock: vi.fn(),
}));

import { createClient } from "@/lib/supabase/server";
import { createKnock, createPitch, getKpiForDay, undoKnock } from "@/lib/data/doorlog";
import { processPitch } from "@/lib/coach/doorlog/worker";
import { POST, GET } from "../route";

const setAuth = () =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) },
  });
const req = (body: unknown) =>
  ({ json: async () => body, headers: { get: () => null } }) as unknown as Parameters<typeof POST>[0];

const PITCH = {
  kind: "pitch" as const,
  outcome: "sold" as const,
  localDate: "2026-08-18",
  clientKnockId: "ck-1",
  name: "Mon 3:42pm",
  durationMs: 12000,
  storagePath: "co1/rep1/pitch.webm", // correctly company-prefixed
};

beforeEach(() => {
  vi.clearAllMocks();
  setAuth();
  (createPitch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "p1" });
});

describe("POST /door-log — F1 offline-idempotency", () => {
  it("a DEDUPED knock on the pitch path STILL creates the pitch (no lost pitch)", async () => {
    // The knock already existed (offline retry) — createKnock returns the existing id + deduped.
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "k1", deduped: true });
    const res = await POST(req(PITCH));
    expect(res.status).toBe(200);
    // THE GATE: the pitch is created even though the knock deduped.
    expect(createPitch).toHaveBeenCalledTimes(1);
    expect(processPitch).toHaveBeenCalledTimes(1);
  });

  it("a retry that hits the stored pitch hands the worker the STORED row, not a fresh one", async () => {
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "k1", deduped: true });
    (createPitch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "p1",
      stored: { audio_path: "co1/first.webm", status: "transcribing", attempts: 2, created_at: "2026-12-19T10:00:00Z" },
    });
    const res = await POST(req(PITCH));
    expect(res.status).toBe(200);
    expect(processPitch).toHaveBeenCalledWith(
      expect.objectContaining({ id: "p1", audio_path: "co1/first.webm", status: "transcribing", attempts: 2, created_at: "2026-12-19T10:00:00Z" })
    );
  });

  it("a retry that hits a pitch already finished does not kick the worker again", async () => {
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "k1", deduped: true });
    (createPitch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "p1",
      stored: { audio_path: "co1/first.webm", status: "complete", attempts: 1 },
    });
    const res = await POST(req(PITCH));
    expect(res.status).toBe(200);
    expect(processPitch).not.toHaveBeenCalled();
  });

  it("a fresh knock creates the pitch normally", async () => {
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "k1" });
    const res = await POST(req(PITCH));
    expect(res.status).toBe(200);
    expect(createPitch).toHaveBeenCalledTimes(1);
  });

  it("a REAL knock failure (null) is a 500, not a dedupe-success", async () => {
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const res = await POST(req({ ...PITCH, kind: "knock", outcome: "no_answer" }));
    expect(res.status).toBe(500);
    expect(createPitch).not.toHaveBeenCalled();
  });
});

describe("POST /door-log — F3 storagePath binding", () => {
  it("rejects a pitch whose storagePath is not under the caller's company prefix", async () => {
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "k1" });
    const res = await POST(req({ ...PITCH, storagePath: "OTHER-CO/rep1/pitch.webm" }));
    expect(res.status).toBe(400);
    expect(createKnock).not.toHaveBeenCalled(); // rejected before any write
    expect(createPitch).not.toHaveBeenCalled();
  });

  it("rejects a pitch with an EMPTY storagePath and no recordingId — no doomed pitch (audit M3)", async () => {
    (createKnock as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "k1" });
    const res = await POST(req({ ...PITCH, storagePath: "" }));
    expect(res.status).toBe(400); // "A pitch requires audio" — never mints a pitch with an empty audio_path
    expect(createPitch).not.toHaveBeenCalled();
  });
});

describe("GET /door-log — KPI read honesty (audit L1)", () => {
  const getReq = (params: Record<string, string>) =>
    ({
      nextUrl: { searchParams: { get: (k: string) => params[k] ?? null } },
    }) as unknown as Parameters<typeof GET>[0];

  it("a KPI read ERROR returns a 5xx, never a fabricated 0/0/0/0 strip", async () => {
    (getKpiForDay as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("conn reset"));
    const res = await GET(getReq({ date: "2026-08-22" }));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { doorsKnocked?: number; error?: string };
    expect(body.doorsKnocked).toBeUndefined(); // NOT a zeroed strip
    expect(body.error).toBeTruthy();
  });

  it("a day that doesn't exist is a 400, not a read for a rolled-over date or a database error", async () => {
    expect((await GET(getReq({ date: "2026-02-31" }))).status).toBe(400);
    expect((await GET(getReq({ date: "2026-13-01" }))).status).toBe(400);
    expect(getKpiForDay).not.toHaveBeenCalled();
  });

  it("a successful read returns the summed totals", async () => {
    (getKpiForDay as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { doors_knocked: 10, sold: 3, go_backs: 2, not_interested: 1 },
    ]);
    const res = await GET(getReq({ date: "2026-08-22" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { doorsKnocked: number; sold: number };
    expect(body.doorsKnocked).toBe(10);
    expect(body.sold).toBe(3);
  });
});

/**
 * { kind: "undo" } — the quiet undo (0267, founder 2026-09-29). The route MAPS undoKnock's verdict; it must
 * never create a knock on the way, which would turn "take that door back" into "log another door".
 */
describe("POST /door-log — undo", () => {
  const undo = undoKnock as unknown as ReturnType<typeof vi.fn>;

  it("undoes by client id, and does not create a knock", async () => {
    undo.mockResolvedValue({ ok: true, alreadyUndone: false });
    const res = await POST(req({ kind: "undo", clientKnockId: "ck-1" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, undone: true, alreadyUndone: false });
    expect(undo).toHaveBeenCalledWith(expect.objectContaining({ companyId: "co1", clientKnockId: "ck-1", knockId: null }));
    expect(createKnock).not.toHaveBeenCalled();
  });

  it("400 when it does not say which door", async () => {
    const res = await POST(req({ kind: "undo" }));
    expect(res.status).toBe(400);
    expect(undo).not.toHaveBeenCalled();
    expect(createKnock).not.toHaveBeenCalled();
  });

  it.each([
    ["not_found", 404],
    ["too_late", 409],
    ["unavailable", 503],
    ["failed", 500],
  ] as const)("maps %s to %i with a sentence, not a raw error", async (reason, status) => {
    undo.mockResolvedValue({ ok: false, reason });
    const res = await POST(req({ kind: "undo", knockId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(status);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/[a-z]/i);
    expect(createKnock).not.toHaveBeenCalled();
  });
});

