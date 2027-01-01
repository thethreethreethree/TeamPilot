import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/sales-session/[id]/delete-recording — the authz contract and the deletion order.
 *
 * Two things here are worth more than the rest.
 *
 * **The rep must be refused.** This is the founder's stated rule and it is asymmetric on purpose: a recording is
 * evidence of how a call was handled, and a rep who could delete their own worst call could curate what their
 * manager sees. The sibling `save-recording` route deliberately DOES authorise the owning rep, so the two look
 * inconsistent unless the reason is pinned — hence a test that names it.
 *
 * **The bytes go before the pointer.** If the pointer were cleared first and storage then failed, the audio of a
 * real customer conversation would still exist with nothing referring to it and nothing that would ever clean it
 * up. Every failure path below therefore asserts that the row was NOT touched.
 *
 * Handler logic only (mocked storage and DB).
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// Cross-exam round 66 (0610): the call is marked as having its audio removed before anything is removed. The mark is
// tested on its own (audioRemovedMark.round66 and the order tests); here it succeeds and is counted.
const marked = vi.hoisted(() => ({ ids: [] as string[], fail: false }));
vi.mock("@/lib/coach/v5/audioRemovedMark", () => ({
  markAudioRemoved: vi.fn(async (_db: unknown, _co: string, id: string) => {
    marked.ids.push(id);
    return marked.fail ? { ok: false, message: "down" } : { ok: true };
  }),
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/coach/v5/removeRecordingAudio", () => ({ removeRecordingAudio: vi.fn() }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
// 0273 + 0337: the tree and hidden-call verdicts, controllable per test (their own rules are tested in treeAccess / hidePhrases).
const access = vi.hoisted(() => ({ tree: true, hidden: false, fail: false }));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => access.tree) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => {
    if (access.fail) throw new Error("hidden check failed: boom");
    return new Set(access.hidden ? ids : []);
  }),
}));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { removeRecordingAudio } from "@/lib/coach/v5/removeRecordingAudio";
import { recordAudit } from "@/lib/audit/recordAudit";
import { POST } from "../route";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = () => ({ headers: new Headers() }) as never;

/** Records every update the handler attempts, so "the row was not touched" is assertable. */
let updates: Record<string, unknown>[];

function setup(opts: {
  userId?: string | null;
  profile?: { company_id: string | null; role: string | null; sales_coach_role: string | null } | null;
  session?: { id: string; company_id: string; audio_asset_url: string | null } | null;
  updateReturns?: { data: { id: string }[] | null; error: { message: string } | null };
}) {
  const {
    userId = "u1",
    profile = { company_id: "c1", role: "staff", sales_coach_role: "admin" },
    session = { id: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e", company_id: "c1", audio_asset_url: "assets-v1/c1/8ddf8780-39b7-4767-84a5-bcf4f0c4f65e/recording.webm" },
    updateReturns = { data: [{ id: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e" }], error: null },
  } = opts;

  updates = [];

  vi.mocked(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }),
    }),
  } as never);

  vi.mocked(createAdminClient).mockReturnValue({
    storage: {},
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: session }) }) }),
      update: (patch: Record<string, unknown>) => {
        updates.push(patch);
        return { eq: () => ({ eq: () => ({ select: async () => updateReturns }) }) };
      },
    }),
  } as never);
}

beforeEach(() => {
  vi.mocked(createClient).mockReset();
  vi.mocked(createAdminClient).mockReset();
  vi.mocked(removeRecordingAudio).mockReset();
  vi.mocked(recordAudit).mockClear();
  vi.mocked(removeRecordingAudio).mockResolvedValue({ ok: true, chunksRemoved: 0 });
  Object.assign(access, { tree: true, hidden: false, fail: false });
});

describe("who may delete a recording", () => {
  it("401s a caller who is not signed in", async () => {
    setup({ userId: null });
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(401);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
  });

  it("REFUSES the owning rep — the founder's rule, and the opposite of save-recording", async () => {
    // A rep who could delete their own worst call could curate what their manager sees.
    setup({ profile: { company_id: "c1", role: "staff", sales_coach_role: "staff" } });
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Only a manager or an administrator can delete a recording.",
    });
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  it("allows a sales-coach manager", async () => {
    setup({ profile: { company_id: "c1", role: "staff", sales_coach_role: "admin" } });
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(200);
    expect(removeRecordingAudio).toHaveBeenCalledOnce();
  });

  it("allows a company administrator", async () => {
    setup({ profile: { company_id: "c1", role: "admin", sales_coach_role: "staff" } });
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(200);
  });

  it("404s a session in another company, never a 403 that confirms it exists", async () => {
    setup({ session: { id: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e", company_id: "OTHER", audio_asset_url: "assets-v1/x/y.webm" } });
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(404);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
  });

  it("403s a caller with no company rather than reading anything", async () => {
    setup({ profile: { company_id: null, role: "admin", sales_coach_role: "admin" } });
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(403);
  });
});

describe("the bytes go before the pointer", () => {
  // Cross-exam round 66 (0610): a recorder chunk still being retried must not land after the deletion.
  it("marks the call's audio removed before removing the bytes, in the call's company", async () => {
    setup({});
    marked.ids = [];
    marked.fail = false;
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(200);
    expect(marked.ids).toEqual(["8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"]);
    const { markAudioRemoved } = await import("@/lib/coach/v5/audioRemovedMark");
    expect(vi.mocked(markAudioRemoved).mock.calls.at(-1)?.[1]).toBe("c1");
    expect(vi.mocked(markAudioRemoved).mock.invocationCallOrder.at(-1)!).toBeLessThan(vi.mocked(removeRecordingAudio).mock.invocationCallOrder.at(-1)!);
  });
  it("a mark that can't be written deletes nothing and says nothing changed", async () => {
    setup({});
    marked.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    marked.fail = false;
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toMatch(/Nothing was changed/);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
  it("does NOT clear the row when storage refuses", async () => {
    setup({});
    vi.mocked(removeRecordingAudio).mockResolvedValue({
      ok: false,
      reason: "storage-failed",
      message: "permission denied",
    });
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(500);
    // Marked already, so it never says nothing changed (cross-exam round 67).
    const said = ((await res.json()) as { error: string }).error;
    expect(said).toMatch(/still there/);
    expect(said).not.toMatch(/Nothing was changed/);
    // The whole point: a cleared pointer plus live bytes is a recording nobody can find and nothing will remove.
    expect(updates).toHaveLength(0);
    expect(recordAudit).not.toHaveBeenCalled(); // nothing was deleted, so nothing is recorded
  });

  it("does NOT clear the row for a pointer it cannot interpret", async () => {
    setup({});
    vi.mocked(removeRecordingAudio).mockResolvedValue({ ok: false, reason: "malformed-pointer" });
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(409);
    expect(updates).toHaveLength(0);
  });

  it("clears the pointer AND the saved flag once the bytes are gone", async () => {
    setup({});
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(200);
    expect(updates).toEqual([
      {
        audio_asset_url: null,
        recording_saved: false,
        recording_saved_by: null,
        recording_saved_at: null,
      },
    ]);
    // Phase 8 (0284): the deletion is in the audit log, by the person who did it.
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: "recording.delete", objectType: "coaching_session", objectId: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e",
    }));
  });

  it("404s rather than reporting success when the row moved between read and write", async () => {
    setup({ updateReturns: { data: [], error: null } });
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(404);
  });
});

describe("a recording that is already gone", () => {
  it("is a success, and is idempotent for a double-tap", async () => {
    setup({ session: { id: "8ddf8780-39b7-4767-84a5-bcf4f0c4f65e", company_id: "c1", audio_asset_url: null } });
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, alreadyGone: true });
    // Nothing to remove and nothing to clear — the end state the caller asked for already holds.
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
});

describe("a manager who cannot reach the call (review 2026-11-26: the service-role read skipped RLS)", () => {
  it("404s a call whose rep is outside the manager's reporting tree, and deletes nothing", async () => {
    setup({});
    access.tree = false;
    const res = await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"));
    expect(res.status).toBe(404);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
    // A failed tree check is "couldn't check access", not "not found" (review 2026-12-14), and deletes nothing.
    (access as { tree: boolean | null }).tree = null;
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(500);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  it("404s a call hidden from this manager by a company phrase, and deletes nothing", async () => {
    setup({});
    access.hidden = true;
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(404);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  it("refuses with a 500 when the hidden check cannot be answered — never deletes on an unknown", async () => {
    setup({});
    access.fail = true;
    expect((await POST(req(), ctx("8ddf8780-39b7-4767-84a5-bcf4f0c4f65e"))).status).toBe(500);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
  });
});
