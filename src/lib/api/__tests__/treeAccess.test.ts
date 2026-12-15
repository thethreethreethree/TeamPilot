import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * treeAccess (RSS Phase 0 step 8): the reporting-tree question asked by service-role routes, through the
 * CALLER's client. Pins the two failure modes, which differ on purpose: a missing function (0273 not applied)
 * is today's behaviour → allowed; any other failure → refused (an access check that can't be answered fails
 * closed). And the Bearer client is preferred over the cookie one.
 */
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  bearer: null as unknown,
  cookie: vi.fn(),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => state.bearer }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.cookie() }));

import { treeAllowsRep, treeAllowsRepChecked, treeFilterReps, treeFilterRepsChecked } from "../treeAccess";

const req = new Request("http://t/api/x");
const R = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

beforeEach(() => {
  state.rpc.mockReset();
  state.bearer = null;
  state.cookie.mockReset();
  state.cookie.mockReturnValue({ rpc: state.rpc });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("treeAllowsRep", () => {
  it("returns the database's verdict, asked by the caller", async () => {
    state.rpc.mockResolvedValue({ data: false, error: null });
    expect(await treeAllowsRep(req, R)).toBe(false);
    expect(state.rpc).toHaveBeenCalledWith("rss_tree_allows", { rep: R });
    state.rpc.mockResolvedValue({ data: true, error: null });
    expect(await treeAllowsRep(req, R)).toBe(true);
  });

  it("0273 not applied (function missing) → allowed, which is today's behaviour", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    expect(await treeAllowsRep(req, R)).toBe(true);
  });

  it("any other failure → refused, never allowed by accident", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await treeAllowsRep(req, R)).toBe(false);
    state.cookie.mockImplementation(() => {
      throw new Error("cookies() outside a request");
    });
    expect(await treeAllowsRep(req, R)).toBe(false);
  });

  it("a Bearer caller (phone, extension) is asked through their own token, not the cookie session", async () => {
    const bearerRpc = vi.fn(async () => ({ data: true, error: null }));
    state.bearer = { rpc: bearerRpc };
    expect(await treeAllowsRep(req, R)).toBe(true);
    expect(bearerRpc).toHaveBeenCalled();
    expect(state.cookie).not.toHaveBeenCalled();
  });
});

describe("treeFilterReps", () => {
  it("keeps only what the database allows, in the original order", async () => {
    state.rpc.mockResolvedValue({ data: [C, A], error: null });
    expect(await treeFilterReps(req, [A, B, C])).toEqual([A, C]);
    expect(state.rpc).toHaveBeenCalledWith("rss_tree_filter", { reps: [A, B, C] });
  });

  it("missing function → everyone (today); other failure → nobody", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "undefined function" } });
    expect(await treeFilterReps(req, [A, B])).toEqual([A, B]);
    state.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await treeFilterReps(req, [A, B])).toEqual([]);
  });

  it("an empty list asks nothing", async () => {
    expect(await treeFilterReps(req, [])).toEqual([]);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("an id that is not a uuid cannot be a rep", () => {
  it("is not allowed, and the database is never asked (it would refuse the cast)", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } });
    expect(await treeAllowsRepChecked(req, "rep-1")).toBe(false);
    expect(await treeAllowsRep(req, "rep-1")).toBe(false);
    expect(await treeFilterRepsChecked(req, ["x", "y"])).toEqual([]);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is dropped from a list, and the real ids are still asked", async () => {
    state.rpc.mockResolvedValue({ data: [A], error: null });
    expect(await treeFilterRepsChecked(req, [A, "nope"])).toEqual([A]);
    expect(state.rpc).toHaveBeenCalledWith("rss_tree_filter", { reps: [A] });
  });

  it("before 0273 (function missing) a non-uuid is still not passed on as allowed", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "undefined function" } });
    expect(await treeFilterRepsChecked(req, [A, "nope"])).toEqual([A]);
    expect(await treeFilterReps(req, [A, "nope"])).toEqual([A]);
  });
});
