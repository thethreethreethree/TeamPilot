import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/erasure/export (C-SEC-07). Pinned: company admins only; the erasure's own search runs again and
 * a single id it didn't return refuses the whole request; the file holds the ticked calls' current lines, notes,
 * summary and latest brief and the ticked records, nothing unticked; any read failure makes no file; nothing is written
 * but an audit row with the masked hint and counts (never the identifier); the identifier is never in the audit.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { companyId: "co1", userId: "ad1", isAdmin: true } as { companyId: string; userId: string; isAdmin: boolean } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
const audits = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: Record<string, unknown>) => (audits.push(e), true)) }));
const db = vi.hoisted(() => ({
  matches: [] as unknown[],
  prospects: [] as unknown[],
  people: [] as unknown[],
  plans: [] as unknown[],
  briefs: [] as unknown[],
  failTable: "" as string,
  reads: [] as Array<{ table: string; inIds: unknown; eqs?: Array<[string, unknown]> }>,
  writes: 0,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string) => {
      if (fn === "rss_erasure_matches") return { data: db.matches, error: null };
      if (fn === "rss_erasure_day_plan_matches") return { data: db.plans, error: null };
      if (fn === "rss_erasure_prospect_matches") return { data: db.prospects, error: null };
      if (fn === "rss_erasure_contact_matches") return { data: db.people, error: null };
      if (fn === "rss_erasure_brief_matches") return { data: db.briefs, error: null };
      return { data: null, error: { message: "unexpected" } };
    },
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      let inIds: unknown = null;
      const eqs: Array<[string, unknown]> = [];
      for (const m of ["select", "order", "limit", "range"]) b[m] = () => b;
      b.eq = (c: string, v: unknown) => (eqs.push([c, v]), b);
      b.in = (_c: string, v: unknown) => ((inIds = v), b);
      b.insert = () => (db.writes++, b);
      b.then = (res: (v: unknown) => unknown) => {
        db.reads.push({ table, inIds, eqs });
        if (db.failTable === table) return res({ data: null, error: { message: "down" } });
        const rows: Record<string, unknown[]> = {
          coaching_sessions: [{ id: "s1", audio_asset_url: "x" }],
          coaching_transcript_segments_current: [
            { session_id: "s1", speaker: "customer", text: "Call me on 555 0100", seq: 2 },
            { session_id: "s1", speaker: "agent", text: "Hi Betty", seq: 1 },
          ],
          call_notes: [{ session_id: "s1", body: "Wants a callback", created_at: "2026-12-01T10:05:00Z", at_ms: 61000 }],
          after_pitch_summaries: [{ session_id: "s1", payload: { summary: "old" }, created_at: "2026-12-01" }, { session_id: "s1", payload: { summary: "new" }, created_at: "2026-12-02" }],
          remote_call_briefs: [{ session_id: "s1", key_points: ["v1"], next_steps: [], transcript_version: 1 }, { session_id: "s1", key_points: ["v2"], next_steps: ["send"], transcript_version: 2 }],
          profiles: [{ id: "rep1", full_name: "Dana Rep" }],
          deal_briefs: [{ id: 7, brief: { summary: "Betty wants fiber" }, created_at: "2026-12-03" }],
          subject_notes: [{ id: 9, body: "Betty prefers mornings", created_at: "2026-12-04" }],
          deal_element_notes: [{ id: 11, note: "Betty is the champion", ai: null, created_at: "2026-12-05" }],
          deal_ai_field_values: [{ id: 12, value: { text: "Decision maker: Betty Ross" }, cites: null, created_at: "2026-12-06" }],
          engage_activities: [{ id: 13, note: "Left Betty a voicemail", created_at: "2026-12-07" }],
          remote_prospect_tasks: [{ id: 14, created_at: "2026-12-08", task: { title: "Send Betty the quote", description: null } }],
          research_reports: [{ id: 15, report: { summary: [{ text: "Betty signs off", cites: [] }] }, created_at: "2026-12-09" }],
          personal_deal_field_values: [{ id: 16, value: { text: "Betty Ross runs it" }, created_at: "2026-12-10" }],
        };
        return res({ data: rows[table] ?? [], error: null });
      };
      return b;
    },
  }),
}));
import { POST } from "../route";

const post = (b: unknown) => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify(b) }) as never);
const base = { kind: "client_label", value: "Betty Ross" };
beforeEach(() => {
  auth.ctx = { companyId: "co1", userId: "ad1", isAdmin: true };
  audits.length = 0;
  db.reads = [];
  db.writes = 0;
  db.failTable = "";
  db.matches = [
    { session_id: "s1", started_at: "2026-12-01T10:00:00Z", agent_id: "rep1", client_label: "Betty Ross", context: "phone" },
    { session_id: "s2", started_at: "2026-12-02T10:00:00Z", agent_id: "rep1", client_label: "Betty Ross", context: "video" },
  ];
  db.prospects = [{ prospect_id: "p1", name: "Betty Ross", organization: "Ross Bakery" }];
  db.people = [{ entity: "contact", id: "c1", name: "Betty Ross", detail: "Owner" }, { entity: "account", id: "a1", name: "Ross Bakery", detail: null }];
  db.plans = [{ plan_id: 4 }];
  db.briefs = [{ entity: "deal", brief_id: 7, subject_id: "p1", subject_name: "Ross Bakery deal" }, { entity: "contact_note", brief_id: 9, subject_id: "c1", subject_name: "Betty Ross" }];
});

describe("customer data export", () => {
  it("company admins only; a known kind and at least one ticked item", async () => {
    auth.ctx = null;
    expect((await post({ ...base, sessionIds: ["s1"] })).status).toBe(401);
    auth.ctx = { companyId: "co1", userId: "r1", isAdmin: false };
    expect((await post({ ...base, sessionIds: ["s1"] })).status).toBe(403);
    auth.ctx = { companyId: "co1", userId: "ad1", isAdmin: true };
    expect((await post({ kind: "name", value: "x", sessionIds: ["s1"] })).status).toBe(400);
    expect((await post({ ...base })).status).toBe(400);
    expect(audits).toEqual([]);
  });
  it("one id the search didn't return refuses everything", async () => {
    for (const extra of [{ sessionIds: ["s1", "s9"] }, { prospectIds: ["p9"] }, { contactIds: ["a1"] }, { accountIds: ["c1"] }]) {
      const r = await post({ ...base, ...extra });
      expect(r.status).toBe(400);
    }
    expect(db.reads).toEqual([]);
    expect(audits).toEqual([]);
  });
  it("the file: ticked calls in order with named speakers, notes, latest summary and brief; ticked records; what's left out", async () => {
    const r = await post({ ...base, sessionIds: ["s1"], prospectIds: ["p1"], contactIds: ["c1"] });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toMatch(/^attachment; filename="customer-data-\d{4}-\d{2}-\d{2}\.json"$/);
    const f = await r.json();
    expect(f.about).toBe("client B•••");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({
      rep: "Dana Rep", client: "Betty Ross", channel: "Phone", recording: "Stored; not in this file (download it from the call)",
      transcript: [{ speaker: "Dana Rep", text: "Hi Betty" }, { speaker: "Customer", text: "Call me on 555 0100" }],
      notes: [{ written: "2026-12-01T10:05:00Z", atSecond: 61, text: "Wants a callback" }],
      aiSummary: { summary: "new" },
      aiBrief: { keyPoints: ["v2"], nextSteps: ["send"] },
    });
    expect(f.pipelineProspects).toEqual([{ name: "Betty Ross", organization: "Ross Bakery" }]);
    expect(f.contacts).toEqual([{ name: "Betty Ross", title: "Owner" }]);
    expect(f.accounts).toEqual([]);
    expect(f.notIncluded.join(" ")).toMatch(/1 mention this customer/);
    expect(f.briefsAndNotes).toEqual([
      { kind: "AI deal brief", about: "Ross Bakery deal", written: "2026-12-03", content: { summary: "Betty wants fiber" } },
      { kind: "Note on a contact", about: "Betty Ross", written: "2026-12-04", content: "Betty prefers mornings" },
    ]);
    expect(db.reads.find((x) => x.table === "deal_briefs")?.inIds).toEqual([7]);
    expect(db.reads.find((x) => x.table === "coaching_transcript_segments_current")?.inIds).toEqual(["s1"]);
    expect(db.writes).toBe(0);
    expect(audits).toEqual([expect.objectContaining({ action: "erasure.export", meta: { hint: "client B•••", kind: "client_label", sessions: 1, prospects: 1, contacts: 1, accounts: 0, briefsAndNotes: 2 } })]);
    expect(JSON.stringify(audits)).not.toContain("Betty");
  });
  it("a failed read makes no file and records nothing", async () => {
    db.failTable = "call_notes";
    const r = await post({ ...base, sessionIds: ["s1"] });
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/no file was made/);
    expect(audits).toEqual([]);
  });
  it("0516/0517: a deal's playbook note, AI field answer, Engage note and to-do naming them are in the file", async () => {
    db.briefs = [
      { entity: "playbook_note", brief_id: 11, subject_id: "p1", subject_name: "Ross Bakery deal" },
      { entity: "ai_field", brief_id: 12, subject_id: "p1", subject_name: "Ross Bakery deal" },
      { entity: "engage_note", brief_id: 13, subject_id: "p1", subject_name: "Ross Bakery deal" },
      { entity: "deal_todo", brief_id: 14, subject_id: "p1", subject_name: "Ross Bakery deal" },
    ];
    const r = await post({ ...base, sessionIds: ["s1"] });
    expect(r.status).toBe(200);
    const f = await r.json();
    expect(f.briefsAndNotes).toEqual([
      { kind: "Playbook note on a deal", about: "Ross Bakery deal", written: "2026-12-05", content: { note: "Betty is the champion", aiRead: null } },
      { kind: "AI field answer on a deal", about: "Ross Bakery deal", written: "2026-12-06", content: { value: { text: "Decision maker: Betty Ross" }, cites: null } },
      { kind: "Engage step note", about: "Ross Bakery deal", written: "2026-12-07", content: "Left Betty a voicemail" },
      { kind: "To-do on a deal", about: "Ross Bakery deal", written: "2026-12-08", content: { title: "Send Betty the quote", description: null } },
    ]);
  });
  it("C-AI-31: a research report naming them is in the file, read by its id in the company", async () => {
    db.briefs = [{ entity: "research_report", brief_id: 15, subject_id: "a1", subject_name: "Ross Bakery" }];
    const r = await post({ ...base, sessionIds: ["s1"] });
    expect(r.status).toBe(200);
    expect((await r.json()).briefsAndNotes).toEqual([
      { kind: "AI research report on a deal or account", about: "Ross Bakery", written: "2026-12-09", content: { summary: [{ text: "Betty signs off", cites: [] }] } },
    ]);
    expect(db.reads).toContainEqual(expect.objectContaining({ table: "research_reports" }));
  });
  it("C-DEAL-63: a teammate's own field naming them is in the file (the legal request outweighs only-you), read by its id in the company", async () => {
    db.briefs = [{ entity: "personal_field", brief_id: 16, subject_id: "p1", subject_name: "Ross Bakery deal" }];
    const r = await post({ ...base, sessionIds: ["s1"] });
    expect(r.status).toBe(200);
    expect((await r.json()).briefsAndNotes).toEqual([
      { kind: "A teammate's own field on a deal (only they see it in the product)", about: "Ross Bakery deal", written: "2026-12-10", content: "Betty Ross runs it" },
    ]);
    // Read by its id AND in the caller's company: an id from another company is never in the file (review round 47).
    expect(db.reads).toContainEqual(expect.objectContaining({ table: "personal_deal_field_values", inIds: ["16"], eqs: expect.arrayContaining([["company_id", "co1"]]) }));
    db.failTable = "personal_deal_field_values";
    expect((await post({ ...base, sessionIds: ["s1"] })).status).toBe(500);
  });
  it("C-AI-31: a failed research report read makes no file", async () => {
    db.briefs = [{ entity: "research_report", brief_id: 15, subject_id: "a1", subject_name: "Ross Bakery" }];
    db.failTable = "research_reports";
    const r = await post({ ...base, sessionIds: ["s1"] });
    expect(r.status).toBe(500);
    expect(audits).toEqual([]);
  });
});
