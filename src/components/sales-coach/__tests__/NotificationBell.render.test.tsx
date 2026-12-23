// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";

/**
 * The bell, which is no longer the manager's bell.
 *
 * It began as manager-only (gamification Phase 4) and now also carries `pitch_score_corrected` to
 * the REP whose score a manager changed. That makes three things worth pinning:
 *
 *   1. The correction alert is addressed to the rep, in the second person. Every other alert here
 *      is a manager reading about somebody else, and reusing that voice would produce "A rep made
 *      a correction" to the person it happened to.
 *   2. A lost qualification is SAID. An override can cross the 40-base line downward, and a rep
 *      must not learn their pitch stopped counting from a leaderboard they quietly fell off.
 *   3. It links to the session page, where the corrections section actually renders — not to the
 *      Door Log's report card, which takes a different id and merely shares the word "pitch".
 */

vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: vi.fn(),
}));

import { createClient } from "@/lib/supabase/client";
import { NotificationBell } from "../NotificationBell";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

/** Records what the bell subscribes to, so the event filter can be asserted rather than assumed. */
let subscribedTo: Record<string, unknown> | null = null;
const mockRealtime = () => {
  subscribedTo = null;
  const channel: Record<string, unknown> = {};
  channel.on = (_evt: string, cfg: Record<string, unknown>) => {
    subscribedTo = cfg;
    return channel;
  };
  channel.subscribe = () => channel;
  asMock(createClient).mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    channel: () => channel,
    removeChannel: () => {},
  });
};

const CORRECTION = {
  id: "n1",
  agent_id: "rep1",
  session_id: "sess-9",
  type: "pitch_score_corrected" as const,
  payload: { item_label: "Options close", total: 72.5, qualifying: true },
  created_at: new Date().toISOString(),
  read_at: null,
};

const STRONG = {
  id: "n2",
  agent_id: "rep2",
  session_id: "sess-2",
  type: "strong_session" as const,
  payload: { agent_name: "Ada Vance", total: 91 },
  created_at: new Date().toISOString(),
  read_at: null,
};

const fetchMock = vi.fn();
const respond = (notifications: unknown[], unread = notifications.length) =>
  fetchMock.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ notifications, unread }),
  }));

/** Open the dropdown — the list only renders once the bell is clicked. */
const openBell = async () => {
  const bell = await screen.findByRole("button");
  fireEvent.click(bell);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  mockRealtime();
});
afterEach(cleanup);

describe("a correction speaks to the rep it happened to", () => {
  it("is written in the second person, not about a third party", async () => {
    respond([CORRECTION]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/A manager made a correction to Options close/i)).toBeTruthy();
    // The manager-voice fallback would have produced "A rep …" for the person it happened to.
    expect(screen.queryByText(/^A rep/)).toBeNull();
  });

  it("gives the new score in the alert itself", async () => {
    respond([CORRECTION]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/your score is now 72.5/i)).toBeTruthy();
  });

  it("says when the pitch no longer counts", async () => {
    // The worst way to find this out is from a leaderboard you have quietly fallen off.
    respond([{ ...CORRECTION, payload: { ...CORRECTION.payload, qualifying: false } }]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/no longer counts/i)).toBeTruthy();
  });

  it("stays silent about counting when the pitch still counts", async () => {
    respond([CORRECTION]);
    render(<NotificationBell />);
    await openBell();
    expect(screen.queryByText(/no longer counts/i)).toBeNull();
  });

  it("still renders when the payload is missing its detail", async () => {
    // A row written by an older build, or a payload that lost a key. An alert that says nothing is
    // better than one that throws and takes the whole dropdown with it.
    respond([{ ...CORRECTION, payload: {} }]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/A manager made a correction/i)).toBeTruthy();
  });
});

describe("the link goes where the correction actually renders", () => {
  it("sends a correction to the session page, not the door log report card", async () => {
    respond([CORRECTION]);
    const { container } = render(<NotificationBell />);
    await openBell();
    await screen.findByText(/A manager made a correction/i);
    const href = container.querySelector("a")?.getAttribute("href");
    // PitchScorePanel — and the corrections section — render on /dashboard/sales-coach/[id].
    expect(href).toBe("/dashboard/sales-coach/sess-9");
    expect(href).not.toContain("report-card");
    expect(href).not.toContain("after-pitch");
  });

  it("still sends a manager alert to the debrief", async () => {
    respond([STRONG]);
    const { container } = render(<NotificationBell />);
    await openBell();
    await screen.findByText(/ran a strong session/i);
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      "/dashboard/sales-coach/sess-2/after-pitch"
    );
  });
});

describe("the manager alerts it already carried still work", () => {
  it("renders a strong session in the third person", async () => {
    respond([STRONG]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Ada Vance ran a strong session — 91 points/i)).toBeTruthy();
  });

  it("renders a deal with its value", async () => {
    respond([
      { ...STRONG, id: "n3", type: "deal_closed" as const, payload: { agent_name: "Bo Iqbal", deal_value: 1200 } },
    ]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Bo Iqbal closed a deal \(\$1,200\)/i)).toBeTruthy();
  });

  it("shows both kinds in one list without either breaking the other", async () => {
    respond([CORRECTION, STRONG]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/A manager made a correction/i)).toBeTruthy();
    expect(screen.getByText(/ran a strong session/i)).toBeTruthy();
  });
});

describe("empty is said, not implied", () => {
  it("says there are none when there are none", async () => {
    respond([], 0);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/No notifications yet/i)).toBeTruthy();
  });

  it("keeps the last state when a later read fails, rather than blanking", async () => {
    // A transient failure must not wipe alerts the rep has already been shown. The re-read has to
    // come from the POLL: clicking the bell only toggles the dropdown, so an earlier version of
    // this test never re-fetched at all and passed against a component that blanked on failure.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      respond([CORRECTION]);
      render(<NotificationBell />);
      await openBell();
      await screen.findByText(/A manager made a correction/i);

      fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({}) }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(61_000);
      });

      expect(screen.getByText(/A manager made a correction/i)).toBeTruthy();
      expect(screen.queryByText(/No notifications yet/i)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the realtime subscription covers a refreshed alert", () => {
  it("listens for every change, not only INSERT", async () => {
    // Every notification in this table used to be an insert. The correction notice is an UPSERT:
    // a SECOND correction on one pitch UPDATES the existing row. Under an INSERT-only
    // subscription the first correction arrives instantly and every one after it waits for the
    // 60s poll — the confusing way round, and invisible unless the filter itself is asserted.
    respond([CORRECTION]);
    render(<NotificationBell />);
    await screen.findByRole("button");
    await waitFor(() => expect(subscribedTo).not.toBeNull());

    expect(subscribedTo).toMatchObject({
      event: "*",
      schema: "public",
      table: "manager_notifications",
    });
    // Still scoped to this subscriber: RLS enforces it per-subscriber, and the filter is what
    // stops the client asking for rows it would not be given.
    expect(String(subscribedTo!.filter)).toBe("recipient_id=eq.me");
  });
});

describe("the three types this bell did not know it was being sent", () => {
  /**
   * 0261 and 0262 added `recording_comment`, `recording_share_requested` and `pattern_coached`,
   * each with a migration, a CHECK entry, a writer and a reason — and this file knew none of
   * them. Every one would have fallen through `text()` to the deal-closed branch and told a rep
   * "A rep closed a deal" about a coaching note on their own pitch. Written, delivered, wrong.
   *
   * Same family as the `pattern_events` defect gated the same day, one level down: not a table
   * with no writer, but a VALUE in a closed set that no surface renders. `writer:audit` cannot
   * see this one — the table has plenty of writers. The defence is the exhaustive switch, which
   * makes a new type a compile error rather than a wrong sentence.
   */
  const at = (type: string, payload: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    id: `x-${type}`,
    agent_id: "rep1",
    session_id: null,
    type,
    payload,
    created_at: new Date().toISOString(),
    read_at: null,
    ...extra,
  });

  it("says a manager commented, and where in the pitch", async () => {
    respond([at("recording_comment", { pitch_id: "p1", timestamp_s: 442 })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/left a comment on one of your pitches at 7:22/i)).toBeTruthy();
  });

  it("links a comment to its call page — the door-log report card can't open a scored recording (pre-Zoom review)", async () => {
    respond([at("recording_comment", { pitch_id: "p1", timestamp_s: 10 }, { session_id: "sess-7" })]);
    render(<NotificationBell />);
    await openBell();
    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe("/dashboard/sales-coach/sess-7");
  });

  it("a phone or video dispute opens Coaching at the dispute; a door dispute opens Coach Assessment at it (round 3)", async () => {
    respond([at("score_disputed", { pitch_id: "p9", channel: "phone", item_label: "Tone" })]);
    const first = render(<NotificationBell />);
    await openBell();
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/dashboard/remote-sales/coaching#dispute-p9");
    first.unmount();
    respond([at("score_disputed", { pitch_id: "p8", item_label: "Tone" })]);
    render(<NotificationBell />);
    await openBell();
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/dashboard/sales-coach/coach-assessment#dispute-p8");
  });

  it("a comment on a recording with no call links nowhere rather than to a page that can't show it", async () => {
    respond([at("recording_comment", { pitch_id: "p1", timestamp_s: 10 })]);
    render(<NotificationBell />);
    await openBell();
    await screen.findByText(/left a comment/i);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("a rep's feedback request opens the call page, where the manager answers (pre-Zoom review)", async () => {
    respond([at("feedback_requested", { excerpt: "How did I handle price?" }, { session_id: "sess-8" })]);
    render(<NotificationBell />);
    await openBell();
    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe("/dashboard/sales-coach/sess-8");
  });

  it("renders a comment with no pitch id as unclickable rather than linking somewhere wrong", async () => {
    // A bell that links to the wrong place is worse than one that links nowhere.
    respond([at("recording_comment", {})]);
    render(<NotificationBell />);
    await openBell();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says a manager asked to play a pitch to the team", async () => {
    respond([at("recording_share_requested", { pitch_id: "p1" })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/asked to play one of your pitches to the team/i)).toBeTruthy();
  });

  it("uses the ACTION to choose the verb for a pattern alert", async () => {
    // One notification type carries three manager actions, so the payload decides the sentence.
    respond([at("pattern_coached", { action: "drill_assigned", pattern_label: "Trucks notice" })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/assigned you a drill on “Trucks notice”/i)).toBeTruthy();
  });

  it("says coached when that is what happened", async () => {
    respond([at("pattern_coached", { action: "coached", pattern_label: "Trucks notice" })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/coached you on “Trucks notice”/i)).toBeTruthy();
  });

  it("sends a pattern alert to Pattern Interrupt, which has no session id at all", async () => {
    respond([at("pattern_coached", { action: "note", pattern_label: "Trucks notice" })]);
    render(<NotificationBell />);
    await openBell();
    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe("/dashboard/sales-coach/pattern-interrupt");
  });

  it("never tells a rep that a rep closed a deal about their own coaching", async () => {
    // The exact wrong sentence the fall-through produced.
    respond([
      at("pattern_coached", { action: "coached", pattern_label: "Trucks notice" }),
      at("recording_comment", { pitch_id: "p1" }),
      at("recording_share_requested", { pitch_id: "p1" }),
    ]);
    render(<NotificationBell />);
    await openBell();
    await screen.findByText(/coached you on/i);
    expect(screen.queryByText(/closed a deal/i)).toBeNull();
  });
});

describe("the one alert that points back at the manager", () => {
  const at = (type: string, payload: Record<string, unknown>) => ({
    id: `y-${type}`,
    agent_id: "rep1",
    session_id: null,
    type,
    payload,
    created_at: new Date().toISOString(),
    read_at: null,
  });

  it("names the rep, because this one is a manager reading about somebody else", async () => {
    // Every other rep-related alert in this bell is addressed TO the rep in the second person.
    // This is the exception, and getting the voice wrong would tell a manager "you say a clip
    // looks wrong" about a dispute they did not raise.
    respond([at("pattern_clip_disputed", { agent_name: "Humza Khan", pattern_label: "Trucks notice" })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Humza Khan says a clip looks wrong on “Trucks notice”/i)).toBeTruthy();
  });

  it("falls back to 'A rep' rather than printing a uuid", async () => {
    respond([at("pattern_clip_disputed", { pattern_label: "Trucks notice" })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/A rep says a clip looks wrong/i)).toBeTruthy();
  });

  it("sends the manager to the board where the pattern is", async () => {
    respond([at("pattern_clip_disputed", { agent_name: "Humza Khan" })]);
    render(<NotificationBell />);
    await openBell();
    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe("/dashboard/sales-coach/pattern-interrupt");
  });
});

describe("opening the bell marks read only what it showed", () => {
  /** The POST bodies the bell sent, in order. */
  const posts = () =>
    fetchMock.mock.calls
      .filter((c) => (c[1] as { method?: string } | undefined)?.method === "POST")
      .map((c) => JSON.parse((c[1] as { body: string }).body) as Record<string, unknown>);

  const unreadPage = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...STRONG, id: `n${i}`, read_at: null }));

  it("posts the ids it displayed, never { all: true }", async () => {
    // THE DEFECT THIS PINS: `{ all: true }` is an unbounded write. The list is capped at fifty,
    // so opening the bell marked read every notification older than the page as well — rows the
    // panel had never shown and had no way to show. A dispute from a rep can land in there.
    respond(unreadPage(3), 137);
    render(<NotificationBell />);
    await openBell();
    await waitFor(() => expect(posts().length).toBe(1));
    expect(posts()[0]).toEqual({ ids: ["n0", "n1", "n2"] });
    expect(posts()[0]).not.toHaveProperty("all");
  });

  it("drops the badge by what it showed, not to zero", async () => {
    // 137 unread, 3 shown → 134 still waiting. Zeroing it would tell the recipient they are done.
    respond(unreadPage(3), 137);
    render(<NotificationBell />);
    await openBell();
    await waitFor(() => expect(screen.getByLabelText(/134 unread/)).toBeTruthy());
  });

  it("posts nothing when every row it showed was already read", async () => {
    // `{ ids: [] }` is a 400 from the body schema, and there is nothing to say anyway.
    respond([{ ...STRONG, read_at: new Date().toISOString() }], 0);
    render(<NotificationBell />);
    await openBell();
    await waitFor(() => expect(screen.getByText(/Ada Vance/)).toBeTruthy());
    expect(posts()).toEqual([]);
  });

  it("still marks everything when the button that says all is pressed", async () => {
    // The unbounded write is not the bug; doing it without being asked was. A person pressing a
    // button labelled "Mark all read" has said what they mean.
    respond(unreadPage(2), 137);
    render(<NotificationBell />);
    await openBell();
    fireEvent.click(await screen.findByText("Mark all read"));
    await waitFor(() => expect(posts().some((p) => p.all === true)).toBe(true));
  });
});

describe("the panel says when it is showing a page", () => {
  it("names the total when there are more than it fetched", async () => {
    respond([STRONG], 1);
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ notifications: [STRONG], unread: 1, total: 137 }),
    }));
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Showing the 1 most recent of 137/)).toBeTruthy();
  });

  it("says nothing when the page is the whole set", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ notifications: [STRONG], unread: 1, total: 1 }),
    }));
    render(<NotificationBell />);
    await openBell();
    expect(screen.queryByText(/Showing the/)).toBeNull();
  });

  it("says nothing when the response has no count at all", async () => {
    // A browser holding a bundle from before the count existed, or a failed count. Absent is not
    // zero, and the panel must render exactly as it did yesterday.
    respond([STRONG], 1);
    render(<NotificationBell />);
    await openBell();
    expect(screen.queryByText(/Showing the/)).toBeNull();
    expect(await screen.findByText(/Ada Vance/)).toBeTruthy();
  });
});

describe("a count the server could not read", () => {
  it("shows no badge rather than a number nothing stands behind", async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ notifications: [{ ...STRONG, read_at: null }], unread: null, total: null }),
    }));
    render(<NotificationBell />);
    const bell = await screen.findByRole("button");
    await waitFor(() => expect(bell.getAttribute("aria-label")).toBe("Notifications"));
  });
});

describe("call_scored (0332): the rep's call score landed", () => {
  it("says the score and opens the call page", async () => {
    respond([{ ...CORRECTION, id: "n9", type: "call_scored" as const, payload: { client_label: "Betty", total: 83 } }]);
    const { container } = render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Your call with Betty is scored: 83 \/ 100/)).toBeTruthy();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/dashboard/sales-coach/sess-9");
  });
});

describe("NotificationBell — searches you follow (F12.7, 2026-11-26)", () => {
  const withFollowed = (searches: unknown[]) =>
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => (String(url).startsWith("/api/coach/remote/saved-searches") ? { available: true, searches } : { notifications: [], unread: 0, total: 0 }),
    }));

  it("a followed search with new calls counts on the badge and opens the search, which it names", async () => {
    withFollowed([
      { id: "s1", name: "Pricing objections", query: "q=price", following: true, newCount: 3, newCapped: false },
      { id: "s2", name: "Quiet", query: "", following: true, newCount: 0, newCapped: false },
      { id: "s3", name: "Not followed", query: "", following: false, newCount: 0, newCapped: false },
      { id: "s4", name: "Couldn't check", query: "", following: true, newCount: null, newCapped: false },
    ]);
    render(<NotificationBell />);
    const bell = await screen.findByRole("button", { name: "Notifications (1 unread)" });
    fireEvent.click(bell);
    const link = screen.getByRole("link", { name: /3 new calls match “Pricing objections”/ });
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/search?q=price&saved=s1");
    expect(screen.queryByText(/Quiet|Not followed|Couldn't check/)).toBeNull();
    expect(screen.queryByText("No notifications yet.")).toBeNull();
    fireEvent.click(link);
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeTruthy(); // gone from the badge at once
  });

  it("a capped count says so", async () => {
    withFollowed([{ id: "s1", name: "Busy", query: "", following: true, newCount: 50, newCapped: true }]);
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole("button", { name: "Notifications (1 unread)" }));
    expect(screen.getByRole("link", { name: /50\+ new calls match “Busy”/ }).getAttribute("href")).toBe("/dashboard/remote-sales/search?saved=s1");
  });
});

describe("the forecast reminder (0391; F22.4)", () => {
  it("names the day it's due and opens the forecast board", async () => {
    respond([{ id: "n9", agent_id: "me", session_id: null, type: "forecast_due", payload: { period: "2026-Q4", due_day: "2026-11-30" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/Your forecast for 2026 Q4 is due on Monday/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?view=forecast");
  });
});

describe("customer churn-risk alerts (0477; C-ACCT-07)", () => {
  it("says a customer on your deals reads At risk, without its name, and opens the account", async () => {
    respond([{ id: "n12", agent_id: "me", session_id: null, type: "account_churn_risk", payload: { account_id: "acc1", brief_at: "2026-12-13T10:00:00Z" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/A customer account on your deals now reads At risk/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/accounts/acc1");
  });
});

describe("renewal alerts (0479; C-ACCT-08)", () => {
  it("says a deal needs a contract, without its name, and opens the deal", async () => {
    respond([{ id: "n16", agent_id: "me", session_id: null, type: "contract_missing", payload: { deal_id: "d3", stage_id: "s2" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/at a stage that needs a contract/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d3");
  });

  it("says a quiet deal is back, without its name, and opens the deal", async () => {
    respond([{ id: "n15", agent_id: "me", session_id: null, type: "deal_back", payload: { deal_id: "d2", back_at: "2026-12-13T09:00:00Z" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/A deal that had gone quiet is back/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d2");
  });

  it("names the renewal date, without the deal's name, and opens the deal", async () => {
    respond([{ id: "n14", agent_id: "me", session_id: null, type: "renewal_due", payload: { deal_id: "d1", close_date: "2027-01-10" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/A renewal on your deals comes up on Jan 10, 2027 — open the deal/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
  });
});

describe("door pitch failure alerts (0429)", () => {
  it("the rep reads that their pitch couldn't be processed, why, and it opens the pitch", async () => {
    respond([{ id: "n10", agent_id: "me", session_id: null, type: "door_pitch_failed", payload: { pitch_id: "p1", role: "rep", reason: "No speech was detected in this recording." }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/A door pitch you recorded couldn't be processed\. No speech was detected/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/sales-coach/doors/report-card/p1");
  });
  it("a manager reads whose pitch failed", async () => {
    respond([{ id: "n11", agent_id: "r1", session_id: null, type: "door_pitch_failed", payload: { pitch_id: "p2", role: "manager", agent_name: "Rae", reason: "This pitch couldn't be analyzed. The fault is on our side, not your pitch." }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Rae's door pitch couldn't be processed\. This pitch couldn't be analyzed/)).toBeTruthy();
  });
});

describe("lost door recording alerts (0430)", () => {
  it("the rep is told what to do and taken to the door app; a manager is told whose phone", async () => {
    respond([{ id: "n12", agent_id: "me", session_id: null, type: "door_recording_lost", payload: { local_date: "2026-11-02", role: "rep" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/saved no audio today\. Close and reopen the door app/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/sales-coach/door");
  });
  it("manager wording names the rep", async () => {
    respond([{ id: "n13", agent_id: "r1", session_id: null, type: "door_recording_lost", payload: { local_date: "2026-11-02", role: "manager", agent_name: "Rae" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Rae's phone saved a door recording with no audio today/)).toBeTruthy();
  });
});

describe("contact changes on a deal (0487; C-DEAL-54, C-DEAL-27)", () => {
  it("a champion who left is said as such, without a name, and opens the deal", async () => {
    respond([{ id: "n17", agent_id: "me", session_id: null, type: "contact_changed", payload: { deal_id: "d4", contact_id: "c1", event_id: "9", change: "left", champion: true }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText(/Your champion on an open deal has left the company/);
    expect(line.closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d4");
  });
  it("a new title on another contact asks the rep to check their part", async () => {
    respond([{ id: "n18", agent_id: "me", session_id: null, type: "contact_changed", payload: { deal_id: "d5", contact_id: "c2", event_id: "10", change: "title", champion: false }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/has a new title — check they still play the same part/)).toBeTruthy();
  });
});

describe("needs-coaching alert (0495; C-ENAB-14)", () => {
  it("names the rep and points, opens the call page, and shows no trophy", async () => {
    respond([{ id: "n30", agent_id: "r1", session_id: "s9", type: "session_needs_coaching", payload: { agent_name: "Dana", total: 31, band: "needs_coaching" }, created_at: new Date().toISOString(), read_at: null }]);
    const { container } = render(<NotificationBell />);
    await openBell();
    const line = await screen.findByText("Dana had a session that needs coaching — 31 points");
    const link = line.closest("a");
    expect(link?.getAttribute("href")).toBe("/dashboard/sales-coach/s9");
    expect(link?.querySelector("svg")).toBeNull();
    expect(container).toBeTruthy();
  });
});

describe("an agent waiting for approval (0508, C-AI-26)", () => {
  const ran = (payload: Record<string, unknown>) => ({ id: "x-agent", agent_id: "rep1", session_id: null, type: "agent_ran", payload, created_at: new Date().toISOString(), read_at: null });
  it("says it waits for you and opens Engage on Agents", async () => {
    respond([ran({ agent_name: "Gate", deal_id: "d1", waiting: true })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Gate is waiting for your approval on a deal/)).toBeTruthy();
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/dashboard/remote-sales/engage?tab=agents");
  });
  it("an agent that acted still opens the deal", async () => {
    respond([ran({ agent_name: "Gate", deal_id: "d1" })]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/Gate acted on a deal/)).toBeTruthy();
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
  });
});

describe("a coaching plan set for you (0510, C-ENAB-40)", () => {
  it("says who set it and the goal, and opens Training", async () => {
    respond([{ id: "x-plan", agent_id: "rep1", session_id: null, type: "coaching_plan_set", payload: { plan_id: "p1", goal: "Ask for the sale" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    // No name in the payload reads "Your manager", never the rep fallback "A rep" (review 2026-12-14).
    expect(await screen.findByText(/^Your manager set you a coaching plan: “Ask for the sale” — open Training to see it/)).toBeTruthy();
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/dashboard/remote-sales/training");
  });
  it("names the manager when the notice carries their name", async () => {
    respond([{ id: "x-plan2", agent_id: "m1", session_id: null, type: "coaching_plan_set", payload: { plan_id: "p2", goal: "Ask for the sale", agent_name: "Mo Diaz" }, created_at: new Date().toISOString(), read_at: null }]);
    render(<NotificationBell />);
    await openBell();
    expect(await screen.findByText(/^Mo Diaz set you a coaching plan/)).toBeTruthy();
  });
});
