import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Research before you reach out, the free read (review round 46): a title scan that fails (more contacts with the
 * title's words than PERSONA_SCAN_MAX, or any read error) no longer hides the record the person can open. The answer
 * says `scanFailed` with null counts, so a page from before the update (which needs numbers) still says the read failed
 * rather than "0 people match". A failed contact or record read still fails it all.
 */
const paged = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPaged: vi.fn(async () => {
    if (paged.fail) throw new Error("persona contacts exceeded 20000 rows — refusing to fetch unbounded; use a server-side aggregate");
    return [];
  }),
  fetchAllPagedIn: vi.fn(async () => []),
}));
const records = vi.hoisted(() => ({ contact: { text: "Contact: Dana; title VP of Operations." } as { text: string } | "failed", account: { text: "Account: Acme." } as { text: string } | "failed" }));
vi.mock("../dealRecord", () => ({
  loadContactRecord: vi.fn(async () => records.contact),
  loadAccountRecord: vi.fn(async () => records.account),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/claude", () => ({ personaResearchCoach: vi.fn() }));
vi.mock("@/lib/api/aiRunClaim", () => ({ withAiRunClaim: vi.fn() }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()), NO_VIEWER: "none" }));
vi.mock("../dealCalls", () => ({ loadCallsByIds: vi.fn() }));
vi.mock("../playbook", () => ({ callsBlock: vi.fn() }));
vi.mock("../../followThrough", () => ({ numberedTranscript: vi.fn() }));

import { personaGet } from "../personaResearchRun";

const CID = "11111111-1111-4111-8111-111111111111";
function db(contact: { error?: boolean } = {}) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () =>
      contact.error ? { data: null, error: { message: "boom" } } : { data: { id: CID, name: "Dana", title: "VP of Operations", account_id: "a1" }, error: null },
  };
  return { from: () => chain } as never;
}

beforeEach(() => {
  paged.fail = false;
  records.contact = { text: "Contact: Dana; title VP of Operations." };
  records.account = { text: "Account: Acme." };
});

describe("personaGet", () => {
  it("a title scan that fails still answers the record, with scanFailed and null counts", async () => {
    paged.fail = true;
    const res = await personaGet(db(), CID);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.scanFailed).toBe(true);
    expect(j.people).toBeNull();
    expect(j.calls).toBeNull();
    expect(j.noTitle).toBe(false);
    expect(j.record).toEqual({ contact: "Contact: Dana; title VP of Operations.", contactLeftOut: false, account: "Account: Acme.", accountLeftOut: false });
  });
  it("a scan that works answers numbers and no scanFailed", async () => {
    const res = await personaGet(db(), CID);
    const j = await res.json();
    expect(res.status).toBe(200);
    expect(j.scanFailed).toBeUndefined();
    expect(j.people).toBe(0);
    expect(j.calls).toBe(0);
    expect(j.record.contact).toBe("Contact: Dana; title VP of Operations.");
  });
  it("a failed record or contact read still fails it all", async () => {
    records.contact = "failed";
    expect((await personaGet(db(), CID)).status).toBe(500);
    records.contact = { text: "x" };
    expect((await personaGet(db({ error: true }), CID)).status).toBe(500);
  });
});
