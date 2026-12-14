import { describe, it, expect, vi } from "vitest";

/**
 * PATCH /api/coach/sales-session/[id] from the app (review 2026-12-14). The app sends a Bearer token and no cookie.
 * The route authenticated through the caller's own client, then read the session through the default cookie client,
 * which is anonymous for the app: no row, 404, and the app's outbox dropped the rename as refused. The access read
 * must go through the same client the caller authenticated with.
 */
const scoped = {
  auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => scoped }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } })),
}));
vi.mock("@/lib/data/salesCoach", () => ({
  // RLS stand-in: the row is visible only through the caller's own client.
  getSession: vi.fn(async (id: string, client?: unknown) => (client === scoped ? { id, agentId: "owner", status: "ended" } : null)),
  renameSession: vi.fn(async (id: string, label: string) => ({ id, agentId: "owner", clientLabel: label, status: "ended" })),
  setSessionStatus: vi.fn(),
  getSessionTranscript: vi.fn(),
}));

import { PATCH } from "../route";
import { renameSession } from "@/lib/data/salesCoach";

describe("an app (Bearer) rename", () => {
  it("reads the session through the caller's client and renames it", async () => {
    const res = await PATCH({ json: async () => ({ clientLabel: "Corner house" }) } as never, { params: Promise.resolve({ id: "s1" }) });
    expect(res.status).toBe(200);
    expect(renameSession).toHaveBeenCalledWith("s1", "Corner house");
  });
});
