import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({ card: { id: "c" } as unknown, upserted: [] as Array<{ external_id: string | null }>, storedIds: new Set<string>() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) =>
      t === "fin_corporate_cards"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: st.card, error: null }) }) }) }
        : {
            upsert: (rows: Array<{ external_id: string | null }>) => ({
              select: async () => {
                // Like the unique (card_id, external_id): a null id never conflicts.
                const kept = rows.filter((r) => r.external_id === null || !st.storedIds.has(r.external_id));
                kept.forEach((r) => r.external_id && st.storedIds.add(r.external_id));
                st.upserted.push(...kept);
                return { data: kept.map((_, i) => ({ id: String(i) })), error: null };
              },
            }),
          },
  }),
}));

import { POST } from "../route";

const CARD = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({ id: CARD }) };
const req = (csv: string) => new NextRequest("http://x", { method: "POST", body: JSON.stringify({ csv }) });
const WITH_ID = "Date,Amount,Description,Id\n2026-12-01,-10.00,Coffee,t1\n2026-12-02,-20.00,Taxi,t2\n";
const NO_ID = "Date,Amount,Description\n2026-12-01,-10.00,Coffee\n2026-12-02,-20.00,Taxi\n";

beforeEach(() => { st.card = { id: "c" }; st.upserted = []; st.storedIds = new Set(); });

describe("POST /api/finance/cards/[id]/import", () => {
  it("a statement with ids: a second import is all duplicates and nothing is unchecked", async () => {
    const first = await (await POST(req(WITH_ID), ctx)).json();
    expect(first).toMatchObject({ imported: 2, duplicates: 0, unchecked: 0 });
    const again = await (await POST(req(WITH_ID), ctx)).json();
    expect(again).toMatchObject({ imported: 0, duplicates: 2, unchecked: 0 });
  });

  it("a statement with no id column: every row is counted as unchecked, because a repeat would be stored again", async () => {
    const j = await (await POST(req(NO_ID), ctx)).json();
    expect(j).toMatchObject({ imported: 2, unchecked: 2 });
  });

  it("a card outside the company is a 404 and nothing is written", async () => {
    st.card = null;
    expect((await POST(req(WITH_ID), ctx)).status).toBe(404);
    expect(st.upserted).toEqual([]);
  });

  it("a file with no readable rows is refused", async () => {
    expect((await POST(req("Date,Amount\nnot-a-date,abc\n"), ctx)).status).toBe(400);
  });
});
