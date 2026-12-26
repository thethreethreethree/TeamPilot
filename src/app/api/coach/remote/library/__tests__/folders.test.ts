import { describe, it, expect, vi, beforeEach } from "vitest";

/** F12.6 / F9.16 (2026-11-25): a named folder in your own library ("Listen later"), found by name or created; note kept. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => null)));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: "s1", companyId: "co1", agentId: "rep1", audioDurationSeconds: 60, endedAt: null, startedAt: "2026-11-20T10:00:00Z" })) }));
vi.mock("@/lib/storage/assets", () => ({ assetUrlToStoragePath: () => "p", signAssetUrls: vi.fn(async (paths: string[]) => new Map(paths.map((p) => [p, "https://signed/a"]))) }));
vi.mock("@/lib/coach/remote/library", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/library")>()),
  shareBySession: vi.fn(async () => new Map()),
}));
const st = vi.hoisted(() => ({
  lookups: [] as Array<[string, unknown]>,
  inserts: [] as Array<{ t: string; row: Record<string, unknown> }>,
  existing: [] as unknown[],
  events: [] as unknown[], // 0346 folder archive/restore rows
  folder: null as Record<string, unknown> | null, // the folder an archive/restore targets
  queue: [] as Array<Record<string, unknown>>, // successive single-row folder reads (add by id, then its ancestors)
  items: [] as unknown[], // the folder's whole-call items for the call (reuse check)
  removals: [] as unknown[],
  itemsError: null as null | { message: string },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn !== "rss_library_folder_find_or_create") return { data: false, error: null }; // 0337: no call is hidden in these tests
      // 0365: one level found (by name, any case) or made — recorded like the old insert so the expectations read the same.
      st.lookups.push(["is_company", args.p_is_company], ["owner_id", args.p_owner], ["current_parent_id", args.p_parent]);
      const hit = (st.existing as Array<{ id: string; name?: string }>).find((f) => (f.name ?? "").trim().toLowerCase() === String(args.p_name).trim().toLowerCase());
      if (hit) return { data: hit.id, error: null };
      st.inserts.push({ t: "library_folders", row: { company_id: args.p_company, owner_id: args.p_owner, is_company: args.p_is_company, name: args.p_name, parent_id: args.p_parent } });
      return { data: "f-new", error: null };
    },
    from: (name: string) => {
      // 0360: the route reads folders through library_folders_current (the current parent); same rows here.
      const t = name === "library_folders_current" ? "library_folders" : name;
      const b: Record<string, unknown> = {};
      for (const m of ["select", "in", "order", "limit", "is"]) b[m] = () => b;
      b.eq = (k: string, v: unknown) => (t === "library_folders" && st.lookups.push([k, v]), b);
      b.insert = (row: Record<string, unknown>) => (st.inserts.push({ t, row }), b);
      b.maybeSingle = async () => {
        if (t !== "library_folders") return { data: { id: "item-1" }, error: null };
        const next = st.queue.length ? st.queue.shift()! : st.folder ?? { id: "f-new" };
        // A queued { __error } is a failed read of that row.
        return "__error" in next ? { data: null, error: { message: String(next.__error) } } : { data: next, error: null };
      };
      b.then = (res: (v: unknown) => unknown) =>
        res(
          t === "library_items"
            ? { data: st.itemsError ? null : st.items, error: st.itemsError }
            : { data: t === "library_folders" ? st.existing : t === "library_folder_events" ? st.events : t === "library_item_removals" ? st.removals : [], error: null },
        );
      b.range = async (f: number) => ({ data: f > 0 ? [] : t === "library_folder_events" ? st.events : [], error: null });
      return b;
    },
  }),
}));
import { POST } from "../route";

const add = (body: Record<string, unknown>) => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ action: "add", sessionId: "s1", ...body }) }) as never);
beforeEach(() => {
  st.lookups = [];
  st.inserts = [];
  st.existing = [];
  st.events = [];
  st.folder = null;
  st.queue = [];
  st.items = [];
  st.removals = [];
  st.itemsError = null;
});

describe("saving a call the folder already holds (OPEN.md library-duplicates)", () => {
  it("reuses the live item: no second item, and the reply says so", async () => {
    st.items = [{ id: "item-old", note: null, created_at: "2026-12-01T00:00:00Z" }];
    const r = await add({ scope: "mine", folderName: "Listen later" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ item: { id: "item-old" }, alreadySaved: true });
    expect(st.inserts.some((i) => i.t === "library_items")).toBe(false);
  });

  it("a removed item doesn't count: the call is saved again", async () => {
    st.items = [{ id: "item-old", note: null, created_at: "2026-12-01T00:00:00Z" }];
    st.removals = [{ item_id: "item-old" }];
    const r = await add({ scope: "mine", folderName: "Listen later" });
    expect(await r.json()).toMatchObject({ alreadySaved: false });
    expect(st.inserts.some((i) => i.t === "library_items")).toBe(true);
  });

  it("a clip is always its own item", async () => {
    st.items = [{ id: "item-old", note: null, created_at: "2026-12-01T00:00:00Z" }];
    await add({ scope: "mine", folderName: "Listen later", clip: { startMs: 1000, endMs: 5000, title: "Price" } });
    expect(st.inserts.some((i) => i.t === "library_items")).toBe(true);
  });

  it("a failed read of the folder's items is a 500, never a silent second copy", async () => {
    st.itemsError = { message: "boom" };
    const r = await add({ scope: "mine", folderName: "Listen later" });
    expect(r.status).toBe(500);
    expect(st.inserts.some((i) => i.t === "library_items")).toBe(false);
  });
});

describe("library folders by name", () => {
  it("'Listen later' in your own library: looked up by name for you, created on first use, with the note", async () => {
    const r = await add({ scope: "mine", folderName: "  Listen   later ", note: "before Friday's 1:1" });
    expect(r.status).toBe(200);
    // Names are compared in code without regard to case (review 2026-11-26), so the lookup lists the level's folders.
    expect(st.lookups).toEqual(expect.arrayContaining([["is_company", false], ["owner_id", "u1"]]));
    expect(st.inserts.find((i) => i.t === "library_folders")!.row).toMatchObject({ owner_id: "u1", is_company: false, name: "Listen later" });
    expect(st.inserts.find((i) => i.t === "library_items")!.row).toMatchObject({ folder_id: "f-new", note: "before Friday's 1:1" });
  });
  it("no name: your 'Mine' folder, as before", async () => {
    await add({ scope: "mine" });
    expect(st.inserts.find((i) => i.t === "library_folders")!.row).toMatchObject({ name: "Mine" });
  });
  it("an existing folder of that name is reused, not duplicated", async () => {
    st.existing = [{ id: "f-old", name: "objections " }]; // same name, other case and spacing — still reused
    await add({ scope: "mine", folderName: "Objections" });
    expect(st.inserts.some((i) => i.t === "library_folders")).toBe(false);
    expect(st.inserts.find((i) => i.t === "library_items")!.row).toMatchObject({ folder_id: "f-old" });
  });
});

describe("archiving a folder (0346, F12.6)", () => {
  const act = (action: string, folderId = "f1") => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ action, folderId }) }) as never);
  it("the owner archives and restores their own folder; the event is recorded", async () => {
    st.folder = { id: "f1", owner_id: "u1", is_company: false };
    expect((await act("archive")).status).toBe(200);
    expect((await act("restore")).status).toBe(200);
    expect(st.inserts.filter((i) => i.t === "library_folder_events").map((i) => i.row)).toEqual([
      { company_id: "co1", folder_id: "f1", kind: "archive", actor_id: "u1" },
      { company_id: "co1", folder_id: "f1", kind: "restore", actor_id: "u1" },
    ]);
  });
  it("someone else's personal folder is not found; a company folder needs a manager", async () => {
    st.folder = { id: "f1", owner_id: "other", is_company: false };
    expect((await act("archive")).status).toBe(404);
    st.folder = { id: "f1", owner_id: "other", is_company: true };
    expect((await act("archive")).status).toBe(403); // requireSalesCoachManager → null in this file
    expect(st.inserts).toEqual([]);
  });
  it("adding to an archived folder brings it back instead of hiding the call", async () => {
    st.existing = [{ id: "f-old", name: "Objections" }];
    st.events = [{ id: 5, folder_id: "f-old", kind: "archive" }];
    const r = await add({ scope: "mine", folderName: "Objections" });
    expect((await r.json()).restored).toBe(true);
    expect(st.inserts.find((i) => i.t === "library_folder_events")!.row).toMatchObject({ folder_id: "f-old", kind: "restore" });
  });
});

describe("nested folders (0353, F12.6)", () => {
  it("\"Objections / Pricing\" finds or creates each level inside the one before it", async () => {
    const r = await add({ scope: "mine", folderName: " Objections /  Pricing " });
    expect(r.status).toBe(200);
    const created = st.inserts.filter((i) => i.t === "library_folders").map((i) => i.row);
    expect(created).toEqual([
      expect.objectContaining({ name: "Objections", parent_id: null }),
      expect.objectContaining({ name: "Pricing", parent_id: "f-new" }),
    ]);
    expect(st.lookups).toEqual(expect.arrayContaining([["current_parent_id", "f-new"]]));
    expect(st.inserts.find((i) => i.t === "library_items")!.row).toMatchObject({ folder_id: "f-new" });
  });
  it("more than three levels is refused with the reason", async () => {
    const r = await add({ scope: "mine", folderName: "A / B / C / D" });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/at most 3 levels/);
    expect(st.inserts).toEqual([]);
  });
  it("saving inside an archived folder brings the archived folder back (once)", async () => {
    st.existing = [{ id: "f-old", name: "Objections" }, { id: "f-old", name: "Pricing" }]; // every level resolves to an existing folder
    st.events = [{ id: 5, folder_id: "f-old", kind: "archive" }];
    const r = await add({ scope: "mine", folderName: "Objections / Pricing" });
    expect((await r.json()).restored).toBe(true);
    expect(st.inserts.filter((i) => i.t === "library_folder_events")).toHaveLength(1);
  });

  it("adding by folder id restores an archived folder above it (review 2026-11-26)", async () => {
    const { requireSalesCoachManager } = await import("@/lib/api/requireSalesCoachManager");
    vi.mocked(requireSalesCoachManager).mockResolvedValue({ userId: "u1", companyId: "co1" } as never);
    // the target "Pricing" (f-child), then its parent row lookups: f-child → parent f-top → no parent
    st.queue = [{ id: "f-child" }, { current_parent_id: "f-top" }, { current_parent_id: null }];
    st.events = [{ id: 7, folder_id: "f-top", kind: "archive" }];
    const r = await add({ scope: "company", folderId: "f-child" });
    vi.mocked(requireSalesCoachManager).mockResolvedValue(null);
    expect((await r.json()).restored).toBe(true);
    expect(st.inserts.find((i) => i.t === "library_folder_events")!.row).toMatchObject({ folder_id: "f-top", kind: "restore" });
  });
  it("a failed folder read fails the save, never 'not found' or a save out of sight (review 2026-12-20)", async () => {
    const { requireSalesCoachManager } = await import("@/lib/api/requireSalesCoachManager");
    vi.mocked(requireSalesCoachManager).mockResolvedValue({ userId: "u1", companyId: "co1" } as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
    st.queue = [{ __error: "boom" }];
    expect((await add({ scope: "company", folderId: "f-child" })).status).toBe(500);
    // The target is read, then its parent's row fails: the archived parent can't be checked, so nothing is saved.
    st.queue = [{ id: "f-child" }, { __error: "boom" }];
    st.inserts = [];
    expect((await add({ scope: "company", folderId: "f-child" })).status).toBe(500);
    vi.mocked(requireSalesCoachManager).mockResolvedValue(null);
    expect(st.inserts.filter((i) => i.t === "library_items")).toEqual([]);
  });
  it("0360: moving a folder is an event naming the new parent; a company folder needs a manager", async () => {
    const move = (body: Record<string, unknown>) => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ action: "move", ...body }) }) as never);
    st.folder = { id: "f1", owner_id: "u1", is_company: false };
    expect((await move({ folderId: "f1", toFolderId: "f2" })).status).toBe(200);
    expect(st.inserts).toEqual([{ t: "library_folder_events", row: { company_id: "co1", folder_id: "f1", kind: "move", to_parent: "f2", actor_id: "u1" } }]);
    expect((await move({ folderId: "f1", toFolderId: "" })).status).toBe(200);
    expect(st.inserts[1]!.row).toMatchObject({ to_parent: null }); // to the top level
    const { requireSalesCoachManager } = await import("@/lib/api/requireSalesCoachManager");
    vi.mocked(requireSalesCoachManager).mockResolvedValue(null);
    st.folder = { id: "f1", owner_id: "other", is_company: true };
    expect((await move({ folderId: "f1", toFolderId: null })).status).toBe(403);
  });
});

