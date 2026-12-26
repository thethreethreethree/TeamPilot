import { describe, it, expect, vi, beforeEach } from "vitest";
import { topicDecisionRunKey } from "@/lib/coach/remote/askRunKey";

/**
 * One System response per dialogue (sweep 2026-12-26). A re-press, a second tab or a teammate pressing while the first
 * response was written paid for a second one and posted a second marker and event. Pinned: a dialogue that already has
 * its response returns it and pays nothing; a press while a run holds the claim is a 409 busy answer; a response saved
 * between the first read and the claim is returned; the save only fills an empty response, so a raced run keeps the first.
 */
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]>, result: "won" as "won" | "taken" | "unavailable" }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.held.has(c.key) ? "taken" : claims.result),
  releaseOnce: async (_db: unknown, c: { key: string }) => void claims.calls.push(["release", c.key]),
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/claude", () => ({ proposeDecisionDialogue: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { proposeDecisionDialogue } from "@/lib/claude";
import { POST } from "../route";

const ID = "9948c645-c094-4477-84f4-c7acdbeb2bb6";
const full = { engagement: "e", addedPerspective: "", suggestion: { action: "a", why: "w" }, comparison: "c" };
const saved = { engagement: "first", addedPerspective: "", suggestion: { action: "x", why: "y" }, comparison: "z" };
const db = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  // The responses each read of the dialogue sees, in turn, before the store's own value (a run that saves in between).
  reads: [] as unknown[],
  updates: [] as unknown[],
  inserts: [] as string[],
}));

function sb() {
  const chain = (t: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    let onlyEmpty = false;
    let patch: Record<string, unknown> | null = null;
    c.select = () => c;
    c.eq = () => c;
    c.is = (col: string, v: unknown) => ((onlyEmpty = col === "system_response" && v === null), c);
    c.update = (v: Record<string, unknown>) => ((patch = v), c);
    c.insert = () => (db.inserts.push(t), { then: (f: (r: { error: null }) => void) => (f({ error: null }), Promise.resolve()) });
    c.maybeSingle = async () => {
      if (t === "chat_participants") return { data: { user_id: "u1", left_at: null }, error: null };
      if (patch) {
        if (onlyEmpty && db.row.system_response) return { data: null, error: null };
        db.updates.push(patch);
        db.row = { ...db.row, ...patch };
        return { data: db.row, error: null };
      }
      if (db.reads.length) db.row = { ...db.row, system_response: db.reads.shift() };
      return { data: db.row, error: null };
    };
    return c;
  };
  return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: chain };
}
const call = () => POST({} as never, { params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  vi.clearAllMocks();
  claims.held.clear();
  claims.calls = [];
  claims.result = "won";
  db.row = { id: ID, company_id: "co1", topic_id: "t1", phase: "elicit", situation: "s", user_diagnosis: "d", user_proposal: "p", system_response: null };
  db.reads = [];
  db.updates = [];
  db.inserts = [];
  vi.mocked(createClient).mockResolvedValue(sb() as never);
  vi.mocked(proposeDecisionDialogue).mockResolvedValue({ text: JSON.stringify(full), provider: "p", model: "m" } as never);
});

describe("respond: one response per dialogue (sweep 2026-12-26)", () => {
  it("the first press pays once, under the dialogue's claim, and saves one response, one marker and one event", async () => {
    const r = await call();
    expect(r.status).toBe(200);
    expect((await r.json()).row.system_response).toEqual(full);
    expect(proposeDecisionDialogue).toHaveBeenCalledTimes(1);
    expect(claims.calls).toEqual([["claim", topicDecisionRunKey(ID)], ["release", topicDecisionRunKey(ID)]]);
    expect(db.updates).toHaveLength(1);
    expect(db.inserts).toEqual(["chat_messages", "events"]);
  });

  it("a dialogue that already has its response returns it: nothing paid, no claim, nothing written", async () => {
    db.row.system_response = saved;
    db.row.phase = "respond";
    const r = await call();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.row.system_response).toEqual(saved);
    expect(j.already).toBe(true);
    expect(proposeDecisionDialogue).not.toHaveBeenCalled();
    expect(claims.calls).toEqual([]);
    expect(db.updates).toEqual([]);
    expect(db.inserts).toEqual([]);
  });

  it("a press while a run holds the dialogue's claim: 409 busy, and nothing is paid for", async () => {
    claims.held.add(topicDecisionRunKey(ID));
    const r = await call();
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(proposeDecisionDialogue).not.toHaveBeenCalled();
  });

  it("a response saved between the first read and the claim is returned, not paid for again", async () => {
    db.reads = [null, saved];
    const r = await call();
    expect(r.status).toBe(200);
    expect((await r.json()).row.system_response).toEqual(saved);
    expect(proposeDecisionDialogue).not.toHaveBeenCalled();
    expect(db.inserts).toEqual([]);
  });

  it("a run that raced another (no claim could be made) keeps the first response and posts no second marker", async () => {
    claims.result = "unavailable";
    vi.mocked(proposeDecisionDialogue).mockImplementationOnce(async () => {
      db.row = { ...db.row, system_response: saved };
      return { text: JSON.stringify(full), provider: "p", model: "m" } as never;
    });
    const r = await call();
    expect(r.status).toBe(200);
    expect((await r.json()).row.system_response).toEqual(saved);
    expect(db.updates).toEqual([]);
    expect(db.inserts).toEqual([]);
  });
});
