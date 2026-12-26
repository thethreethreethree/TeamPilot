import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/sales-session/[id]/attribute-unlabelled — the rep answers "whose voice
 * is this?" for a transcript that is already saved but unattributed.
 *
 * Load-bearing properties pinned here:
 *  - OWNER-ONLY (writes the canonical transcript via the service role — A18).
 *  - NEVER rewrites attributed speech: one agent or customer turn and it refuses (409).
 *  - The relabel is scoped to the speaker that was READ, so a slower concurrent answer changes
 *    nothing rather than overwriting the first.
 *  - `spoken_at` is never in the payload, so answering CANNOT lose the timing — the whole
 *    reason this route exists instead of an echo through /label-transcript.
 *  - It is a NEW VERSION via relabel_session_transcript (0269), never an UPDATE: the table's
 *    append-only rule turned the old `.update()` into nothing while the route said "attributed"
 *    (2026-10-03; no production segment ever had source "manual").
 *  - No default for `mine`: guessing which way a rep meant to answer is the fabricated
 *    attribution the entire path exists to avoid.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/coach/v5/generateSessionArtifacts", () => ({
  generateSessionArtifacts: vi.fn(async () => ({})),
}));
// The run claim a press of Score this pitch takes (review round 50): free unless a test holds the call's key.
const runClaim = vi.hoisted(() => ({ held: new Set<string>(), asked: [] as Array<{ key: string; staleMs: number }> }));
vi.mock("@/lib/api/aiRunClaim", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/aiRunClaim")>()),
  claimServerRun: vi.fn(async (a: { key: string; staleMs: number }) => {
    runClaim.asked.push({ key: a.key, staleMs: a.staleMs });
    return runClaim.held.has(a.key) ? null : async () => {};
  }),
}));
vi.mock("@/lib/coach/pitchScore/scoreSession", () => ({
  scoreSession: vi.fn(async () => ({ ok: true, pitchId: "p1", alreadyScored: false })),
}));
vi.mock("next/server", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, after: (fn: () => unknown) => void fn() };
});
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => []),
}));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateSessionArtifacts } from "@/lib/coach/v5/generateSessionArtifacts";
import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import { scoreSession } from "@/lib/coach/pitchScore/scoreSession";
import { POST } from "../route";

const mk = <T,>(fn: T) => fn as unknown as ReturnType<typeof vi.fn>;

const setAuth = (userId: string | null) =>
  mk(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
  });

/** Captures the relabel call (function name + arguments). `from()` must never be used to write. */
let rpcCall: { name: string; args: Record<string, unknown> } | null;
let rpcResult: { data: number | null; error: unknown };
let fromCalls: string[];
// E6/E10 (2026-11-27): the route reads whether the call came in by API (audit_log) and whether consent was confirmed
// (events) — the only direct table reads it may make; everything it writes still goes through the RPCs.
let viaApi = 0;
let consented = 0;
function setupAdmin() {
  rpcCall = null;
  fromCalls = [];
  viaApi = 0;
  consented = 0;
  rpcResult = { data: 2, error: null };
  mk(createAdminClient).mockReturnValue({
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCall = { name, args };
      return Promise.resolve(rpcResult);
    },
    from: (t: string) => {
      if (t === "audit_log" || t === "events") {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.then = (r: (v: unknown) => unknown) => r({ count: t === "audit_log" ? viaApi : consented, error: null });
        return q;
      }
      fromCalls.push(t);
      throw new Error(`unexpected direct table access: ${t}`);
    },
  });
}
const relabel = (from: string, to: string) => ({
  name: "relabel_session_transcript",
  args: { p_session_id: "sess1", p_from: from, p_to: to },
});

const ctx = { params: Promise.resolve({ id: "sess1" }) };
const req = (body: unknown) =>
  ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];

const unknownTranscript = [
  { speaker: "unknown", text: "Morning, I am from Elostate.", seq: 0 },
  { speaker: "unknown", text: "How much is it?", seq: 1 },
];

beforeEach(() => {
  vi.clearAllMocks();
  setupAdmin();
  setAuth("rep1");
  mk(getSession).mockResolvedValue({ id: "sess1", agentId: "rep1", sessionKind: "sales", startedAt: "2026-09-10T07:52:00Z" });
  mk(getSessionTranscript).mockResolvedValue(unknownTranscript);
});

describe("POST attribute-unlabelled", () => {
  it("labels the whole transcript AGENT when the rep says the voice is theirs", async () => {
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "attributed", speaker: "agent", labeled: 2 });
    expect(rpcCall).toEqual(relabel("unknown", "agent"));
    expect(fromCalls).toEqual([]); // never an UPDATE: the append-only rule would turn it into nothing
  });

  it("labels it CUSTOMER when only the prospect was recorded — a real answer, not a failure", async () => {
    const res = await POST(req({ mine: false }), ctx);
    expect((await res.json()).speaker).toBe("customer");
    // No coaching artifacts: there are still no agent turns, so generating would spend an
    // LLM call to produce the same empty read.
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });

  it("scopes the relabel to speaker=unknown, so a slower concurrent answer changes nothing", async () => {
    await POST(req({ mine: true }), ctx);
    expect(rpcCall?.args).toMatchObject({ p_session_id: "sess1", p_from: "unknown" });
  });

  it("NEVER sends spoken_at — answering cannot lose the timing", async () => {
    // The whole reason this route exists rather than echoing segments through
    // /label-transcript, which rebuilds spoken_at from the payload and nulls it when the
    // payload omits it.
    await POST(req({ mine: true }), ctx);
    expect(rpcCall?.args).not.toHaveProperty("spokenAt");
    expect(rpcCall?.args).not.toHaveProperty("spoken_at");
  });

  it("409s a transcript that already says who spoke — attributed speech is canonical", async () => {
    mk(getSessionTranscript).mockResolvedValue([
      { speaker: "agent", text: "Morning.", seq: 0 },
      { speaker: "unknown", text: "Mm.", seq: 1 },
    ]);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).status).toBe("already-attributed");
    expect(rpcCall).toBeNull();
  });

  it("409s a call with no transcript at all — there is nothing to attribute yet", async () => {
    mk(getSessionTranscript).mockResolvedValue([]);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).status).toBe("no-transcript");
  });

  it("REFUSES to guess when the answer is missing or not a boolean", async () => {
    for (const body of [{}, { mine: "yes" }, { mine: 1 }, { mine: null }]) {
      const res = await POST(req(body), ctx);
      expect(res.status).toBe(400);
    }
    expect(rpcCall).toBeNull();
  });

  it("403s a colleague — only the session's own rep may answer for it", async () => {
    mk(getSession).mockResolvedValue({ id: "sess1", agentId: "someone-else" });
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(403);
    expect(rpcCall).toBeNull();
  });

  it("401s when nobody is signed in", async () => {
    setAuth(null);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(401);
    expect(rpcCall).toBeNull();
  });

  it("regenerates the coaching artifacts once there are agent turns to read", async () => {
    await POST(req({ mine: true }), ctx);
    expect(generateSessionArtifacts).toHaveBeenCalledTimes(1);
  });

  // Audit 2026-11-21: the answer is what makes the call scoreable — score it, as /finalize and /label-transcript do.
  it("scores the call after regenerating, with the owner's own client and skipIfScored", async () => {
    await POST(req({ mine: true }), ctx);
    await vi.waitFor(() => expect(scoreSession).toHaveBeenCalledTimes(1));
    const [arg] = mk(scoreSession).mock.calls[0] ?? [];
    expect(arg).toMatchObject({ sessionId: "sess1", companyId: "co1", skipIfScored: true });
    expect((arg as { db: { auth: unknown } }).db.auth).toBeDefined(); // the caller's client, not the admin one
    expect(mk(generateSessionArtifacts).mock.invocationCallOrder[0]!).toBeLessThan(mk(scoreSession).mock.invocationCallOrder[0]!);
  });

  it("still scores when generation fails, and never scores a customer-only answer", async () => {
    mk(generateSessionArtifacts).mockRejectedValueOnce(new Error("engine down"));
    await POST(req({ mine: true }), ctx);
    await vi.waitFor(() => expect(scoreSession).toHaveBeenCalledTimes(1));
    vi.clearAllMocks();
    setupAdmin();
    setAuth("rep1");
    mk(getSession).mockResolvedValue({ id: "sess1", agentId: "rep1", sessionKind: "sales", startedAt: "2026-09-10T07:52:00Z" });
    mk(getSessionTranscript).mockResolvedValue(unknownTranscript);
    await POST(req({ mine: false }), ctx);
    expect(scoreSession).not.toHaveBeenCalled();
  });

  // Review round 50: the grading takes the call's pitch_score claim; while a press or another server run grades the call,
  // this one is skipped, not paid for twice.
  it("grades under the call's pitch_score claim, by the longest holder's window, and skips while another run holds it", async () => {
    runClaim.asked = [];
    await POST(req({ mine: true }), ctx);
    await vi.waitFor(() => expect(scoreSession).toHaveBeenCalledTimes(1));
    expect(runClaim.asked).toEqual([{ key: "pitch_score:sess1", staleMs: (300 + 60) * 1000 }]);
    vi.clearAllMocks();
    setupAdmin();
    setAuth("rep1");
    mk(getSession).mockResolvedValue({ id: "sess1", agentId: "rep1", sessionKind: "sales", startedAt: "2026-09-10T07:52:00Z" });
    mk(getSessionTranscript).mockResolvedValue(unknownTranscript);
    runClaim.held.add("pitch_score:sess1");
    try {
      await POST(req({ mine: true }), ctx);
      await vi.waitFor(() => expect(runClaim.asked).toHaveLength(2));
      await new Promise((r) => setTimeout(r, 0));
      expect(scoreSession).not.toHaveBeenCalled();
    } finally {
      runClaim.held.clear();
    }
  });

  it("does not claim success when the write failed", async () => {
    rpcResult = { data: null, error: { message: "boom" } };
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(500);
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
    expect(scoreSession).not.toHaveBeenCalled();
  });
});

/**
 * A REP MAY CORRECT A MACHINE; A REP MAY NEVER OVERWRITE A PERSON (10 September 2026).
 *
 * The route used to accept `unknown` only, so a transcript the diarizer had labelled entirely
 * `customer` was permanently unfixable — the rep could see 160 words of their own pitch scoring
 * nothing and had no way to say "that was me". Measured on production that day: of 2,414 stored
 * segments, `source` is `null`, `loudness` or `content`, and NOT ONE is `manual`. Every label in the
 * database is a machine's guess, and six sessions are labelled entirely `customer` — one of them
 * opening "Okay. Well, the whole reason I got sent out here...".
 *
 * The recovery SWEEP still must not touch those, and does not. The distinction is not the label, it
 * is WHO WROTE IT: a rep correcting a machine is the opposite act to a machine overruling a rep.
 */
describe("POST attribute-unlabelled — correcting a machine's label", () => {
  const machineCustomer = [
    { speaker: "customer", text: "Okay. Well, the whole reason I got sent out here", seq: 0, source: "loudness" },
    { speaker: "customer", text: "is we've just finished two roofs on this street.", seq: 1, source: "loudness" },
  ];

  it("relabels an all-CUSTOMER machine transcript to agent when the rep says it was them", async () => {
    mk(getSessionTranscript).mockResolvedValue(machineCustomer);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "attributed", speaker: "agent", labeled: 2 });
    expect(rpcCall).toEqual(relabel("customer", "agent"));
  });

  it("scopes that update to speaker=CUSTOMER — the filter follows what was read, not a literal", async () => {
    // Pinned because the old filter was the literal "unknown". Left alone it would now match no
    // rows and report a save that changed nothing — a success message over an empty write.
    mk(getSessionTranscript).mockResolvedValue(machineCustomer);
    await POST(req({ mine: true }), ctx);
    expect(rpcCall?.args).toMatchObject({ p_session_id: "sess1", p_from: "customer" });
    expect(rpcCall?.args.p_from).not.toBe("unknown");
  });

  it("REFUSES when a person already answered, even though there is only one voice", async () => {
    mk(getSessionTranscript).mockResolvedValue([
      { speaker: "customer", text: "Not interested.", seq: 0, source: "manual" },
      { speaker: "customer", text: "Bye.", seq: 1, source: "manual" },
    ]);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).status).toBe("already-attributed");
    expect(rpcCall).toBeNull(); // a person's answer is not rewritten by a later opinion
  });

  it("REFUSES a two-voice transcript — re-attributing captured speech is a deletion, not a fix", async () => {
    mk(getSessionTranscript).mockResolvedValue([
      { speaker: "agent", text: "Morning, I'm from Elostate.", seq: 0, source: "loudness" },
      { speaker: "customer", text: "How much is it?", seq: 1, source: "loudness" },
    ]);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(409);
    expect(rpcCall).toBeNull();
  });

  it("changes NOTHING and spends nothing when the answer already matches what is stored", async () => {
    mk(getSessionTranscript).mockResolvedValue([
      { speaker: "agent", text: "Morning, I'm from Elostate.", seq: 0, source: "loudness" },
    ]);
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "unchanged", speaker: "agent", labeled: 0 });
    expect(rpcCall).toBeNull();
    expect(generateSessionArtifacts).not.toHaveBeenCalled(); // no LLM spend to reproduce an existing read
  });

  it("still regenerates the coaching once a machine-customer transcript becomes agent turns", async () => {
    mk(getSessionTranscript).mockResolvedValue(machineCustomer);
    await POST(req({ mine: true }), ctx);
    expect(generateSessionArtifacts).toHaveBeenCalled();
  });
});

/**
 * TWO VOICES (2026-10-08). Recovery saves every line 'unknown' when it separated two voices but could not tell which
 * is the rep; `mine: true` used to make the customer's lines the rep's. Now each line keeps its voice id (0270) and
 * the answer names the rep's voice.
 */
describe("POST attribute-unlabelled — a call with two voices", () => {
  const twoVoices = [
    { speaker: "unknown", text: "Hi, I'm with Elostate.", seq: 0, source: null, speakerCluster: "speaker_0" },
    { speaker: "unknown", text: "What does it cost?", seq: 1, source: null, speakerCluster: "speaker_1" },
    { speaker: "unknown", text: "Fifty a month.", seq: 2, source: null, speakerCluster: "speaker_0" },
  ];
  beforeEach(() => mk(getSessionTranscript).mockResolvedValue(twoVoices));

  it("refuses a one-voice 'that's me' and hands back the voices to choose from", async () => {
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.status).toBe("needs-voice");
    expect(body.voices).toEqual([
      { cluster: "speaker_0", sample: "Hi, I'm with Elostate." },
      { cluster: "speaker_1", sample: "What does it cost?" },
    ]);
    expect(rpcCall).toBeNull();
  });

  it("assigns the named voice as the rep, as a new version, and regenerates the coaching", async () => {
    const res = await POST(req({ agentCluster: "speaker_0" }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "attributed", speaker: "agent", agentCluster: "speaker_0", labeled: 2 });
    expect(rpcCall).toEqual({
      name: "assign_session_voices",
      args: { p_session_id: "sess1", p_agent_cluster: "speaker_0" },
    });
    expect(generateSessionArtifacts).toHaveBeenCalledTimes(1);
  });

  it("refuses a voice that is not on the call", async () => {
    const res = await POST(req({ agentCluster: "speaker_9" }), ctx);
    expect(res.status).toBe(400);
    expect(rpcCall).toBeNull();
  });

  it("'none of these is me' still marks the call customer-only", async () => {
    const res = await POST(req({ mine: false }), ctx);
    expect(res.status).toBe(200);
    expect(rpcCall).toEqual(relabel("unknown", "customer"));
  });

  it("says so, and changes nothing, when another answer landed first", async () => {
    rpcResult = { data: 0, error: null };
    const res = await POST(req({ agentCluster: "speaker_0" }), ctx);
    expect(res.status).toBe(409);
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });

  it("a voice answer on a ONE-voice call is refused (that call takes mine: true/false)", async () => {
    mk(getSessionTranscript).mockResolvedValue(unknownTranscript);
    const res = await POST(req({ agentCluster: "speaker_0" }), ctx);
    expect(res.status).toBe(400);
    expect(rpcCall).toBeNull();
  });
});

/** 2026-10-08: "rep or customer" is a sales-call question; a meeting or huddle is refused and nothing is written. */
describe("POST attribute-unlabelled — not a sales call", () => {
  it.each(["meeting", "huddle"])("refuses a %s and writes nothing", async (kind) => {
    mk(getSession).mockResolvedValue({ id: "sess1", agentId: "rep1", sessionKind: kind, startedAt: "2026-09-10T07:52:00Z" });
    const res = await POST(req({ mine: true }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).status).toBe("not-a-sales-call");
    expect(rpcCall).toBeNull();
    expect(generateSessionArtifacts).not.toHaveBeenCalled();
  });
  it("a call uploaded by API is not answered (nor scored) until its rep has confirmed consent (E6/E10)", async () => {
    viaApi = 1;
    consented = 0;
    const r = await POST(req({ mine: true }), ctx);
    expect(r.status).toBe(409);
    expect((await r.json()).status).toBe("consent-needed");
    expect(rpcCall).toBeNull();
  });
});

