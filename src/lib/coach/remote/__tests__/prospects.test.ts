import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { listProspects } from "../prospects";

/**
 * The pipeline list (0303). A to-do is a Task; Tasks are soft-deleted (deleted_at). A to-do deleted on the Tasks
 * board must not keep showing as the prospect's open "To do" — and a failed read is null, never an empty pipeline.
 */
function db(opts: { prospects: unknown[]; links: unknown[]; tasks: unknown[]; accounts?: unknown[]; dealContacts?: unknown[]; signals?: unknown[]; stageList?: unknown; events?: unknown[]; dealCalls?: unknown[]; sessions?: unknown[]; objReads?: unknown[]; objections?: unknown[]; fail?: "prospects" | "tasks" | "accounts_current" | "deal_contacts_current" | "signals" | "remote_prospect_events" | "call_objections" }) {
  const seen: Record<string, Array<[string, ...unknown[]]>> = {};
  const from = (table: string) => {
    const calls: Array<[string, ...unknown[]]> = (seen[table] = []);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "limit", "eq", "in", "is", "neq"]) q[m] = (...a: unknown[]) => (calls.push([m, ...a]), q);
    (q as { then: unknown }).then = (res: (v: unknown) => unknown) => {
      if (opts.fail === table || (opts.fail === "prospects" && table === "remote_prospects_current")) return Promise.resolve(res({ data: null, error: { message: "boom" } }));
      const data =
        table === "remote_prospects_current"
          ? (() => {
              // Honour an id filter, so a chunked read is tested as chunked.
              const inIds = calls.find((c) => c[0] === "in" && c[1] === "id")?.[2] as string[] | undefined;
              return inIds ? opts.prospects.filter((p) => inIds.includes((p as { id: string }).id)) : opts.prospects;
            })()
        : table === "remote_prospect_tasks" ? opts.links
        : table === "accounts_current" ? (opts.accounts ?? [])
        : table === "deal_contacts_current" ? (opts.dealContacts ?? [])
        : table === "remote_prospect_events" ? (opts.events ?? [])
        : table === "remote_prospect_calls" ? (opts.dealCalls ?? [])
        : table === "coaching_sessions" ? (opts.sessions ?? [])
        : table === "call_objection_reads" ? (opts.objReads ?? [])
        : table === "call_objections" ? (opts.objections ?? [])
        : opts.tasks;
      return Promise.resolve(res({ data, error: null }));
    };
    q.maybeSingle = async () => (table === "deal_stage_list_current" ? { data: opts.stageList ?? null, error: null } : { data: null, error: null });
    // Paged reads (2026-11-26: the prospect list is paged, no longer capped at 500): one page, then empty.
    q.range = (fromRow: number, ...rest: unknown[]) => {
      calls.push(["range", fromRow, ...rest]);
      if (fromRow > 0) return Promise.resolve({ data: [], error: null });
      return { then: (q as { then: (r: (v: unknown) => unknown) => unknown }).then } as unknown;
    };
    return q;
  };
  const rpc = async (fn: string, args: { p_ids: string[] }) => {
    (seen[`rpc:${fn}`] ??= []).push(["rpc", args]);
    if (opts.fail === "signals") return { data: null, error: { message: "boom" } };
    return { data: (opts.signals ?? []).filter((x) => args.p_ids.includes((x as { prospect_id: string }).prospect_id)), error: null };
  };
  return { client: { from, rpc } as never, seen };
}

const P = { id: "p1", rep_id: "r1", name: "Betty", organization: null, status: "open", stage_label: null, amount: "1500", next_call_date: null, last_call_at: null, call_count: 1, created_at: "2026-11-22T00:00:00Z" };

describe("listProspects", () => {
  it("reads every requested deal, past 150 ids, newest first (review 2026-12-14)", async () => {
    const many = Array.from({ length: 320 }, (_, i) => ({ ...P, id: `p${String(i).padStart(3, "0")}`, created_at: `2026-11-${String(1 + (i % 28)).padStart(2, "0")}T00:00:00Z` }));
    const { client } = db({ prospects: many, links: [], tasks: [] });
    const rows = await listProspects(client, undefined, { companyId: "co1", ids: many.map((p) => p.id) });
    expect(rows).toHaveLength(320);
    const stamps = rows!.map((r) => r.createdAt);
    expect([...stamps].sort().reverse()).toEqual(stamps);
  });

  it("reads to-dos without soft-deleted tasks, and picks the earliest open one as next", async () => {
    const { client, seen } = db({
      prospects: [P],
      links: [{ prospect_id: "p1", task_id: "t1" }, { prospect_id: "p1", task_id: "t2" }, { prospect_id: "p1", task_id: "t3" }],
      tasks: [
        { id: "t1", title: "Send quote", status: "To Do", due_date: "2026-11-26" },
        { id: "t2", title: "Call back", status: "In Progress", due_date: "2026-11-24" },
        { id: "t3", title: "Old one", status: "Completed", due_date: "2026-11-01" },
      ],
    });
    const rows = (await listProspects(client))!;
    expect(seen.tasks).toContainEqual(["is", "deleted_at", null]);
    expect(rows[0]!.openTodos).toBe(2);
    expect(rows[0]!.nextTodo).toEqual({ id: "t2", title: "Call back", due: "2026-11-24" });
    expect(rows[0]!.amount).toBe(1500);
  });

  it("carries each deal's latest forecast category (C-DEAL-10); the latest event wins; a failed read fails the list", async () => {
    const p2 = { ...P, id: "p2" };
    const { client, seen } = db({
      prospects: [P, p2], links: [], tasks: [],
      events: [
        { id: 1, prospect_id: "p1", kind: "forecast_category", value: { category: "pipeline", reason: "other" }, created_at: "2026-11-01T00:00:00Z" },
        { id: 2, prospect_id: "p1", kind: "forecast_category", value: { category: "commit", reason: "budget_approved" }, created_at: "2026-11-05T00:00:00Z" },
        { id: 3, prospect_id: "p2", kind: "forecast_category", value: { category: "nonsense", reason: "other" }, created_at: "2026-11-05T00:00:00Z" },
        // 0463 (C-FCST-05): region and product line ride the same read; a region text is never read as a category.
        { id: 4, prospect_id: "p2", kind: "region", value: { text: "EMEA" }, created_at: "2026-11-01T00:00:00Z" },
        { id: 5, prospect_id: "p2", kind: "region", value: { text: "North America" }, created_at: "2026-11-06T00:00:00Z" },
        { id: 6, prospect_id: "p1", kind: "product_line", value: { text: "Fiber 1G" }, created_at: "2026-11-06T00:00:00Z" },
      ],
    });
    const rows = (await listProspects(client))!;
    expect(seen.remote_prospect_events).toContainEqual(["in", "kind", ["forecast_category", "region", "product_line", "deal_type", "contract"]]);
    expect(rows.find((r) => r.id === "p1")!.forecastCategory).toBe("commit");
    expect(rows.find((r) => r.id === "p2")!.forecastCategory).toBeNull();
    expect(rows.find((r) => r.id === "p1")).toMatchObject({ region: null, productLine: "Fiber 1G" });
    expect(rows.find((r) => r.id === "p2")).toMatchObject({ region: "North America", productLine: null });
    expect(await listProspects(db({ prospects: [P], links: [], tasks: [], fail: "remote_prospect_events" }).client)).toBeNull();
  });

  it("carries each deal's account name and contact count (0370); a failed account or contact read fails the list", async () => {
    const withAcc = { ...P, account_id: "a1" };
    const { client } = db({ prospects: [withAcc], links: [], tasks: [], accounts: [{ id: "a1", name: "Acme" }], dealContacts: [{ prospect_id: "p1", contact_id: "c1" }, { prospect_id: "p1", contact_id: "c2" }] });
    const rows = (await listProspects(client))!;
    expect(rows[0]).toMatchObject({ accountId: "a1", accountName: "Acme", contacts: 2 });
    expect(await listProspects(db({ prospects: [withAcc], links: [], tasks: [], fail: "accounts_current" }).client)).toBeNull();
    expect(await listProspects(db({ prospects: [withAcc], links: [], tasks: [], fail: "deal_contacts_current" }).client)).toBeNull();
  });

  it("carries Gong's warning facts and each stage's limit (0372); a failed signal read fails the list", async () => {
    const won = { ...P, id: "p2", status: "won" };
    const staged = { ...P, stage_label: "Demo" };
    const { client, seen } = db({
      prospects: [staged, won], links: [], tasks: [],
      signals: [{ prospect_id: "p1", last_two_way_at: "2026-11-20T00:00:00Z", pricing_mentioned: true, stage_entered_at: "2026-11-10T00:00:00Z", contacts: [{ title: "VP Sales", last_on_call: null }] }],
      stageList: { stages: [{ name: "demo", kind: "open", stall_days: 7 }] },
    });
    const rows = (await listProspects(client))!;
    expect(seen["rpc:rss_deal_signals"]).toEqual([["rpc", { p_ids: ["p1", "p2"] }]]); // every deal (0375: closed ones for win/loss)
    expect(rows[0]).toMatchObject({ stallDays: 7, signals: { pricingMentioned: true, contacts: [{ rank: "vp", lastOnCall: null }] } });
    expect(rows[1]!.signals).toBeUndefined(); // no signal row came back for it
    expect(await listProspects(db({ prospects: [P], links: [], tasks: [], fail: "signals" }).client)).toBeNull();
  });

  it("carries the open deals' unhandled objections (C-DEAL-24) from the tracker's counted rows; a failed read fails the list", async () => {
    const sig = { prospect_id: "p1", last_two_way_at: null, pricing_mentioned: false, stage_entered_at: null, contacts: [] };
    const base = {
      prospects: [P, { ...P, id: "p2", status: "won" }], links: [], tasks: [],
      signals: [sig, { ...sig, prospect_id: "p2" }],
      dealCalls: [{ id: 1, prospect_id: "p1", session_id: "s1" }],
      sessions: [{ id: "s1", started_at: "2026-12-10T10:00:00Z" }],
      objReads: [{ id: 1, session_id: "s1", transcript_version: 2, status: "read" }],
      objections: [
        { id: 1, session_id: "s1", rep_id: "r1", transcript_version: 2, category: "price", seq: 4, handled: false },
        { id: 2, session_id: "s1", rep_id: "r1", transcript_version: 2, category: "timing", seq: 8, handled: true },
        { id: 3, session_id: "s1", rep_id: "r1", transcript_version: 1, category: "trust", seq: 2, handled: false }, // an older read
      ],
    };
    const { client, seen } = db(base);
    const rows = (await listProspects(client))!;
    expect(rows[0]!.signals!.objections).toEqual([{ category: "price", at: "2026-12-10T10:00:00Z" }]);
    expect(rows[1]!.signals!.objections).toBeUndefined(); // a closed deal isn't read
    expect(seen.remote_prospect_calls).toContainEqual(["in", "prospect_id", ["p1"]]);
    expect(await listProspects(db({ ...base, fail: "call_objections" }).client)).toBeNull();
  });
  it("reads every prospect, paged by a unique order — no 500 cap (2026-11-26)", async () => {
    const many = Array.from({ length: 600 }, (_, i) => ({ ...P, id: `p${i}` }));
    const { client, seen } = db({ prospects: many, links: [], tasks: [] });
    const rows = (await listProspects(client))!;
    expect(rows).toHaveLength(600);
    expect(seen.remote_prospects_current!.some(([m]) => m === "limit")).toBe(false);
    expect(seen.remote_prospects_current).toContainEqual(["order", "id", { ascending: false }]);
    expect(seen.remote_prospects_current!.some(([m]) => m === "range")).toBe(true);
  });

  it("lite skips the reads its readers never show, and keeps status, account, product line, type and close (2026-12-21)", async () => {
    const { client, seen } = db({
      prospects: [{ ...P, status: "lost", account_id: "a1" }],
      links: [{ prospect_id: "p1", task_id: "t1" }],
      tasks: [{ id: "t1", title: "Send quote", status: "To Do", due_date: "2026-11-26" }],
      accounts: [{ id: "a1", name: "Acme" }],
      dealContacts: [{ prospect_id: "p1", contact_id: "c1" }],
      signals: [{ prospect_id: "p1", last_two_way_at: null, pricing_mentioned: false, stage_entered_at: null, contacts: [], closed_at: "2026-12-01T00:00:00Z" }],
      events: [
        { id: 1, prospect_id: "p1", kind: "product_line", value: { text: "Fiber" }, created_at: "2026-11-23T00:00:00Z" },
        { id: 2, prospect_id: "p1", kind: "deal_type", value: { type: "renewal" }, created_at: "2026-11-23T00:00:00Z" },
      ],
    });
    const rows = (await listProspects(client, undefined, { companyId: "co1", lite: true }))!;
    for (const t of ["remote_prospect_tasks", "tasks", "accounts_current", "deal_contacts_current", "remote_prospect_calls", "deal_stage_list_current"]) expect(seen[t]).toBeUndefined();
    expect(rows[0]).toMatchObject({ status: "lost", accountId: "a1", productLine: "Fiber", closedAt: "2026-12-01T00:00:00Z", openTodos: 0, contacts: 0 });
    expect(rows[0]!.dealType).toBe("renewal");
    // The full read still makes them.
    const full = db({ prospects: [{ ...P, account_id: "a1" }], links: [], tasks: [], accounts: [{ id: "a1", name: "Acme" }] });
    await listProspects(full.client, undefined, { companyId: "co1" });
    expect(full.seen.accounts_current).toBeDefined();
  });

  it("a failed read is null, never an empty pipeline", async () => {
    expect(await listProspects(db({ prospects: [], links: [], tasks: [], fail: "prospects" }).client)).toBeNull();
    expect(await listProspects(db({ prospects: [P], links: [{ prospect_id: "p1", task_id: "t1" }], tasks: [], fail: "tasks" }).client)).toBeNull();
  });
});

describe("listProspects for a scheduled job (companyId, 2026-11-27)", () => {
  const tables = ["remote_prospects_current", "remote_prospect_tasks", "tasks", "accounts_current", "deal_contacts_current", "deal_stage_list_current", "deal_playbooks_current", "remote_prospect_calls", "coaching_sessions", "call_objection_reads", "call_objections"];
  const run = (companyId?: string) => {
    const r = db({ prospects: [{ ...P, account_id: "a1" }], links: [{ prospect_id: "p1", task_id: "t1" }], tasks: [{ id: "t1", title: "x", status: "To Do", due_date: null }], accounts: [{ id: "a1", name: "Acme" }], dealContacts: [{ prospect_id: "p1", contact_id: "c1" }], signals: [{ prospect_id: "p1", last_two_way_at: null, pricing_mentioned: false, stage_entered_at: null, contacts: [] }], dealCalls: [{ id: 1, prospect_id: "p1", session_id: "s1" }] });
    return listProspects(r.client, undefined, companyId ? { companyId } : {}).then(() => r.seen);
  };
  it("pins every table read to the company: the service role has no RLS to do it", async () => {
    const seen = await run("co1");
    for (const t of tables) expect(seen[t], t).toContainEqual(["eq", "company_id", "co1"]);
  });
  it("a user's call adds no pin (RLS is its boundary)", async () => {
    const seen = await run();
    for (const t of tables) expect((seen[t] ?? []).some((c) => c[0] === "eq" && c[1] === "company_id"), t).toBe(false);
  });
});
