import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";

// A signed-in caller who sends a body that is not JSON gets 400, not an unhandled 500 (2026-12-10 audit).
// Every route below read `await req.json()` with no catch, so the parse error escaped the handler.
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
const write = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: write,
    from: (table: string) => {
      if (table !== "profiles") write(table);
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: { company_id: "co1" }, error: null }),
        insert: () => { write(table); return q; },
        update: () => { write(table); return q; },
      };
      return q;
    },
  }),
}));

import * as tasks from "../tasks/route";
import * as problems from "../problems/route";
import * as decisions from "../decisions/route";
import * as resolutions from "../resolutions/route";

const bad = (method: string) =>
  new NextRequest("https://elostate.com/api/x", { method, body: "{not json", headers: { "content-type": "application/json" } });

describe("malformed JSON body → 400, nothing written", () => {
  const cases: [string, (r: NextRequest) => Promise<Response>, string][] = [
    ["tasks POST", tasks.POST, "POST"],
    ["tasks PATCH", tasks.PATCH, "PATCH"],
    ["problems POST", problems.POST, "POST"],
    ["problems PATCH", problems.PATCH, "PATCH"],
    ["problems PUT", problems.PUT, "PUT"],
    ["decisions POST", decisions.POST, "POST"],
    ["resolutions PATCH", resolutions.PATCH, "PATCH"],
  ];
  for (const [name, handler, method] of cases) {
    it(name, async () => {
      write.mockClear();
      const res = await handler(bad(method));
      expect(res.status).toBe(400);
      expect(write).not.toHaveBeenCalled();
    });
  }
});
