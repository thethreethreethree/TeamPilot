import { describe, it, expect, vi } from "vitest";

/** Review 2026-12-21: GET /api/tasks read one page, so a company past 1,000 tasks lost the rest without a sign. */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));

import { createClient } from "@/lib/supabase/server";
import { GET } from "../route";

const ALL = Array.from({ length: 1205 }, (_, i) => ({ id: `t${i}` }));

describe("GET /api/tasks", () => {
  it("returns every task past the 1,000-row page", async () => {
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.is = () => q;
    q.order = () => q;
    q.range = async (from: number, to: number) => ({ data: ALL.slice(from, to + 1), error: null });
    (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: (t: string) =>
        t === "profiles"
          ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { company_id: "c1" }, error: null }) }) }) }
          : q,
    });
    const j = await (await GET()).json();
    expect(j.tasks).toHaveLength(1205);
  });
});
