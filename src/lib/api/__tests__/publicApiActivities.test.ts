import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

/**
 * POST /api/v1/activities (0438; Gong F4.7). Pinned: the "activities" scope; a deal of the key's company only; facts
 * only — a subject or body is refused, not dropped; externalId stored only as its sha-256; a repeat is a 200
 * duplicate, not an error; a time more than a day ahead is refused; a failed read is 500 and writes nothing.
 */
const D = "22222222-2222-4222-8222-222222222222";
const K = "33333333-3333-4333-8333-333333333333";
const st = vi.hoisted(() => ({
  auth: null as unknown,
  scope: "",
  deal: null as unknown,
  contact: null as unknown,
  stopped: 0 as number | null,
  stops: [] as unknown[],
  readFail: false,
  insertErr: null as unknown,
  eqs: [] as Array<[string, string, unknown]>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/publicApi", () => ({ authenticateApiKey: vi.fn(async (_r: unknown, scope: string) => ((st.scope = scope), st.auth)), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("../publicApi", () => ({ authenticateApiKey: vi.fn(async (_r: unknown, scope: string) => ((st.scope = scope), st.auth)), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      q.maybeSingle = async () => ({ data: st.readFail ? null : table === "contacts" ? st.contact : st.deal, error: st.readFail ? { message: "boom" } : null });
      q.insert = async (row: Record<string, unknown>) => (st.inserts.push({ table, row }), { error: st.insertErr });
      return q;
    },
  }),
}));
// C-ENG-06: the stop's own rules are in autoStop.test.ts; here, when the API asks for it and what it answers.
vi.mock("@/lib/coach/remote/engage/autoStop", () => ({
  stopsFlow: (k: string) => k === "email_received" || k === "message_received",
  stopFlowsOnReply: vi.fn(async (_a: unknown, x: unknown) => (st.stops.push(x), st.stopped)),
}));
import { POST } from "@/app/api/v1/activities/route";
const log = (b: unknown) => POST(new Request("http://x/api/v1/activities", { method: "POST", body: JSON.stringify(b) }));
const ok = { dealId: D, kind: "email_sent", occurredAt: "2026-12-01T10:00:00+01:00", source: "HubSpot" };
beforeEach(() => {
  st.auth = { keyId: "k1", companyId: "co1", createdBy: "admin-1", scopes: ["read", "activities"] };
  st.deal = { id: D };
  st.contact = { id: K };
  st.stopped = 0;
  st.stops = [];
  st.readFail = false;
  st.insertErr = null;
  st.eqs = [];
  st.inserts = [];
});

describe("POST /api/v1/activities", () => {
  it("needs the activities scope", async () => {
    st.auth = NextResponse.json({ error: "no" }, { status: 403 });
    expect((await log(ok)).status).toBe(403);
    expect(st.scope).toBe("activities");
    expect(st.inserts).toEqual([]);
  });
  it("logs the fact, in UTC, on the key's company's deal, made by the key's maker", async () => {
    expect((await log({ ...ok, externalId: "<abc@mail.example>" })).status).toBe(201);
    expect(st.eqs).toContainEqual(["remote_prospects", "company_id", "co1"]);
    expect(st.inserts).toEqual([{ table: "deal_activities", row: {
      company_id: "co1", prospect_id: D, kind: "email_sent", occurred_at: "2026-12-01T09:00:00.000Z", source: "HubSpot",
      ref_hash: createHash("sha256").update("HubSpot\0<abc@mail.example>").digest("hex"), actor_id: "admin-1",
    } }]);
    expect(JSON.stringify(st.inserts)).not.toContain("abc@mail");
  });
  it("the same externalId from two tools is two activities, not a duplicate (review 2026-12-14)", async () => {
    await log({ ...ok, externalId: "123" });
    await log({ ...ok, externalId: "123", source: "Outreach" });
    const hashes = st.inserts.map((i) => (i.row as { ref_hash: string }).ref_hash);
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).not.toBe(hashes[1]);
  });
  it("without an externalId nothing is hashed", async () => {
    expect((await log(ok)).status).toBe(201);
    expect(st.inserts[0]!.row.ref_hash).toBeNull();
  });
  it("the same externalId again is a duplicate, not an error", async () => {
    st.insertErr = { code: "23505", message: "dup" };
    const r = await log({ ...ok, externalId: "x1" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, duplicate: true });
  });
  it("refuses words: a subject or body is a 400, nothing written", async () => {
    expect((await log({ ...ok, subject: "Pricing" })).status).toBe(400);
    expect((await log({ ...ok, body: "Hi" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("refuses a bad kind, a time without offset, a bad tool name, and a time more than a day ahead", async () => {
    expect((await log({ ...ok, kind: "call" })).status).toBe(400);
    expect((await log({ ...ok, occurredAt: "2026-12-01 10:00" })).status).toBe(400);
    expect((await log({ ...ok, source: "<script>" })).status).toBe(400);
    expect((await log({ ...ok, occurredAt: new Date(Date.now() + 2 * 86_400_000).toISOString() })).status).toBe(400);
    expect((await log({ ...ok, occurredAt: new Date(Date.now() + 3_600_000).toISOString() })).status).toBe(201);
    expect(st.inserts).toHaveLength(1);
  });
  it("another company's or an unknown deal is 404; a failed read is 500; neither writes", async () => {
    st.deal = null;
    expect((await log(ok)).status).toBe(404);
    st.readFail = true;
    expect((await log(ok)).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("any other write failure is 500", async () => {
    st.insertErr = { code: "XX000", message: "down" };
    expect((await log(ok)).status).toBe(500);
  });
  describe("auto-stop on reply (0478; C-ENG-06)", () => {
    it("a reply received from a named contact is stored with them and stops their flows on the deal", async () => {
      st.stopped = 2;
      const res = await log({ ...ok, kind: "email_received", contactId: K });
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ ok: true, flowsStopped: 2 });
      expect(st.inserts[0]!.row).toMatchObject({ contact_id: K });
      expect(st.eqs).toContainEqual(["contacts", "company_id", "co1"]);
      expect(st.stops).toEqual([{ companyId: "co1", dealId: D, contactId: K, replyAt: "2026-12-01T09:00:00.000Z", actorId: "admin-1", source: "HubSpot" }]);
    });
    it("something sent, or a reply naming no one, stops nothing", async () => {
      expect(await (await log({ ...ok, kind: "email_sent", contactId: K })).json()).toEqual({ ok: true });
      expect(await (await log({ ...ok, kind: "message_received" })).json()).toEqual({ ok: true });
      expect(st.stops).toEqual([]);
    });
    it("a contact the company doesn't have is 404 and nothing is logged; a duplicate stops nothing again", async () => {
      st.contact = null;
      expect((await log({ ...ok, kind: "email_received", contactId: K })).status).toBe(404);
      expect(st.inserts).toEqual([]);
      st.contact = { id: K };
      st.insertErr = { code: "23505", message: "dup" };
      expect((await log({ ...ok, kind: "email_received", contactId: K })).status).toBe(200);
      expect(st.stops).toEqual([]);
    });
    it("a stop that couldn't be checked still logs, and says so", async () => {
      st.stopped = null;
      const j = await (await log({ ...ok, kind: "email_received", contactId: K })).json();
      expect(j).toMatchObject({ ok: true, flowsStopped: null });
      expect(j.note).toMatch(/couldn't check/);
    });
  });
});

