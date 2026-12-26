// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Macro Mode's call view (MACRO-MODE-SPEC: "3 tabs … nothing else"). The ways it could fail a rep while rendering:
 * a call outside the pipeline with no way in, a checklist that saves what the rep unticked, a Coaching tab with no
 * manager comments (the inbox sends managers here), and no way back to the full page.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => false,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));

import { MacroCallView } from "../MacroCallView";

const BRIEF = {
  available: true,
  brief: {
    id: "b1",
    keyPoints: [{ text: "Needs it live before March", seq: 2 }],
    nextSteps: [{ text: "Send the quote Thursday", seq: 3 }],
    nextMeeting: {
      agenda: [{ text: "Walk through the quote" }],
      bringUp: [{ text: "The March deadline", seq: 2 }],
      checklist: [{ text: "Send quote", due: "2026-11-26" }, { text: "Ask about budget", due: null }],
    },
  },
  review: null,
  prospect: null,
  label: "Betty – Acme",
  isOwner: true,
};
let brief: typeof BRIEF = BRIEF;
/** Endpoints that answer with a server error in a test (2026-11-23). */
let failing: string[] = [];

const fetchMock = vi.fn();
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });

beforeEach(() => {
  brief = BRIEF;
  failing = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
    if (failing.some((f) => url.includes(f))) return json({ error: "boom" }, false);
    if (url.endsWith("/brief/review") && init?.method === "POST") return json({ kept: [], failed: 0 });
    if (url.includes("/pipeline-link")) return json({ remote: true, live: false, isOwner: brief.isOwner, label: brief.label, prospect: null, options: [] });
    if (url.includes("/brief")) return json(brief);
    if (url.includes("/summarize")) return json({ summary: "Betty wants Acme live before March." });
    if (url.includes("/followup")) return json({ drafts: [] });
    if (url.includes("pitch-score")) return json({ pitch: { id: "p1", repId: "rep1", base: 82.4, bonus: 5, total: 87.4 } });
    if (url.includes("/review?")) return json({ review: null });
    if (url.includes("pitch-recordings/comment?sessionId=")) return json({ moments: [{ id: "c1", kind: "comment", atSeconds: 5, label: "Max", detail: "Great opener", points: null }], viewerId: "rep1", pitchId: "p1", repId: "rep1" });
    return json({}, false);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("MacroCallView", () => {
  it("Highlights: the brief, key points and next steps, and a way into the pipeline", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    expect(await screen.findByText("Betty wants Acme live before March.")).toBeTruthy();
    expect(screen.getByText("Needs it live before March")).toBeTruthy();
    expect(screen.getByText("Send the quote Thursday")).toBeTruthy();
    expect(await screen.findByRole("option", { name: "New prospect: Betty – Acme" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add to pipeline/ })).toBeTruthy();
  });

  it("Coaching: the score out of 100 and the manager's comment", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    // Action Mode edits 2026-12-19: the score is kept, collapsed by default.
    fireEvent.click(await screen.findByRole("button", { name: "Score and this call's skills" }));
    expect(await screen.findByText("/ 100")).toBeTruthy();
    expect(screen.getByLabelText("Score 82 out of 100")).toBeTruthy();
    expect(await screen.findByText("Great opener")).toBeTruthy();
  });

  it("Coaching: this call's five skills sit above what you did well, read from its graded items (Action Mode edits 2026-12-15)", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes("/pipeline-link")) return json({ remote: true, live: false, isOwner: true, label: null, prospect: null, options: [] });
      if (url.includes("/brief")) return json(brief);
      if (url.includes("pitch-score"))
        return json({ pitch: { id: "p1", base: 80, bonus: 0, total: 80, elements: [
          { elementId: "deliv.talkListen", grade: "full", points: 4, maxPoints: 4 },
          { elementId: "deliv.pace", grade: "partial", points: 1, maxPoints: 2 },
          { elementId: "deliv.tone", grade: "na", points: 0, maxPoints: 2 },
        ] } });
      if (url.includes("/review?")) return json({ review: { strengths: [{ point: "Clear answers", example: null }], growthAreas: [], closing: null } });
      return json({}, false);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    fireEvent.click(await screen.findByRole("button", { name: "Score and this call's skills" }));
    const skills = await screen.findByRole("region", { name: "This call's skills" });
    expect(screen.getByRole("meter", { name: "Talk / listen out of 100" }).getAttribute("aria-valuenow")).toBe("100");
    expect(screen.getByRole("meter", { name: "Rate of speech out of 100" }).getAttribute("aria-valuenow")).toBe("50");
    // "Doesn't apply" is no number, never 0.
    expect(screen.getByRole("meter", { name: "Tone out of 100" }).getAttribute("aria-valuenow")).toBeNull();
    const well = await screen.findByText("Clear answers");
    // Above "What you did well".
    expect(skills.compareDocumentPosition(well) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Coaching: the rubric sections replace the score, Delivery open; the score and skills wait collapsed (Action Mode edits 2026-12-19)", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes("/pipeline-link")) return json({ remote: true, live: false, isOwner: true, label: null, prospect: null, options: [] });
      if (url.includes("/brief")) return json(brief);
      if (url.includes("pitch-score"))
        return json({ pitch: { id: "p1", base: 31, bonus: 0, total: 31, deliveryScaled: false,
          sectionPoints: [{ id: "introduction", label: "Introduction", points: 0, maxPoints: 12 }, { id: "delivery", label: "Delivery", points: 31, maxPoints: 35 }],
          elements: [
            { elementId: "intro.reasonForCall", label: "Reason for the call", section: "introduction", grade: "missed", points: 0, maxPoints: 3, timestampS: null, evidence: "No reason stated." },
            { elementId: "deliv.objectionHandling", label: "Objection handling", section: "delivery", grade: "partial", points: 4, maxPoints: 8, timestampS: 440, evidence: "Acknowledged the price." },
          ] } });
      if (url.includes("/review?")) return json({ review: null });
      return json({}, false);
    });
    const onSeek = vi.fn();
    render(<MacroCallView sessionId="s1" onFullView={() => {}} onSeek={onSeek} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    const sections = await screen.findByRole("region", { name: "Base by section" });
    expect(within(sections).getByRole("button", { name: /Delivery/ }).getAttribute("aria-expanded")).toBe("true");
    expect(within(sections).getByRole("button", { name: /Introduction/ }).getAttribute("aria-expanded")).toBe("false");
    expect(within(sections).getByText("Objection handling")).toBeTruthy();
    expect(within(sections).queryByText("Reason for the call")).toBeNull();
    fireEvent.click(within(sections).getByRole("button", { name: "Play from 7:20" }));
    expect(onSeek).toHaveBeenCalledWith(440);
    // The score and skill bars are kept, closed.
    expect(screen.getByRole("button", { name: "Score and this call's skills" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Score 31 out of 100")).toBeNull();
    expect(screen.queryByRole("region", { name: "This call's skills" })).toBeNull();
  });

  it("Next Meeting: the checklist saves only what the rep kept, as they edited it", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Next Meeting" }));
    fireEvent.click(await screen.findByText("Skip to the coach's suggestions"));
    expect(await screen.findByText("Walk through the quote")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Keep: Ask about budget"));
    fireEvent.change(screen.getByDisplayValue("Send quote"), { target: { value: "Send the quote to Betty" } });
    fireEvent.click(screen.getByText("Save checklist to Tasks"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/brief/review") && i?.method === "POST")).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith("/brief/review") && i?.method === "POST")!;
    expect(JSON.parse(init.body)).toEqual({ briefId: "b1", items: [{ text: "Send the quote to Betty", due: "2026-11-26" }] });
  });

  it("Next Meeting ASKS the rep first (§3.3): the coach's agenda is hidden until they answer, and their items lead", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Next Meeting" }));
    expect(await screen.findByText(/What do you want to cover with Betty – Acme next time\?/)).toBeTruthy();
    expect(screen.queryByText("Walk through the quote")).toBeNull();
    fireEvent.change(screen.getByLabelText(/What do you want to cover/), { target: { value: "Confirm the go-live date\n\nBring two pricing options" } });
    fireEvent.click(screen.getByText("Add my plan, then show the coach's"));
    expect(await screen.findByText("Walk through the quote")).toBeTruthy();
    expect(screen.getByText("The coach's agenda")).toBeTruthy();
    fireEvent.click(screen.getByText("Save checklist to Tasks"));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/brief/review") && i?.method === "POST")).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith("/brief/review") && i?.method === "POST")!;
    expect(JSON.parse(init.body).items.map((x: { text: string }) => x.text)).toEqual([
      "Confirm the go-live date",
      "Bring two pricing options",
      "Send quote",
      "Ask about budget",
    ]);
  });

  it("a manager viewing a rep's call reads it but does not act for the rep (0304)", async () => {
    brief = { ...BRIEF, isOwner: false };
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    expect(await screen.findByText(/the rep adds it from their side/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add to pipeline/ })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Next Meeting" }));
    expect(await screen.findByText("Walk through the quote")).toBeTruthy(); // no ask-first for a non-owner
    expect(screen.getByText(/Waiting for the rep to review it/)).toBeTruthy();
    expect(screen.queryByText("Save checklist to Tasks")).toBeNull();
  });

  it("Coaching, for a manager: neutral wording and no 'Prepare my coaching' — the rep's paid run (pre-Zoom review)", async () => {
    brief = { ...BRIEF, isOwner: false };
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    expect(await screen.findByText(/The rep hasn.t prepared their coaching for this call yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /prepare my coaching/i })).toBeNull();
  });

  it("Coaching, for the rep: their own call offers Prepare my coaching", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    expect(await screen.findByRole("button", { name: /prepare my coaching/i })).toBeTruthy();
  });

  it("always offers the full call page — Macro Mode is never a one-way door", async () => {
    const full = vi.fn();
    render(<MacroCallView sessionId="s1" onFullView={full} />);
    fireEvent.click(await screen.findByText("Show the full call page"));
    expect(full).toHaveBeenCalled();
  });

  // 2026-11-23: a failed read is never shown as "not ready yet" — and never offers a paid re-run.
  it("Coaching: a failed review read says so — no 'Prepare my coaching' (a paid AI run the call may not need)", async () => {
    failing = ["/review?"];
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    expect(await screen.findByText(/couldn.t load your coaching/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /prepare my coaching/i })).toBeNull();
  });

  it("Coaching: a failed score read is not 'appears once the call is scored'", async () => {
    failing = ["pitch-score"];
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    expect(await screen.findByText(/couldn.t load the score/i)).toBeTruthy();
    expect(screen.queryByText(/appears once the call is scored/i)).toBeNull();
  });

  it("Highlights: a failed call-brief read is not 'appears once the call is transcribed'", async () => {
    failing = ["/summarize"];
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    expect(await screen.findByText(/couldn.t load the call brief/i)).toBeTruthy();
    expect(screen.queryByText(/appears once the call is transcribed/i)).toBeNull();
  });

  it("Coaching: with no review yet (a real 'none'), the rep can prepare it", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    expect(await screen.findByRole("button", { name: /prepare my coaching/i })).toBeTruthy();
  });
});


describe("Send to CRM (0330 — the PDF's CRM integration, via the company's webhook)", () => {
  /** POSTs answer with `status`/`body` (or reject for "drop"); each read of this press reads `counts` in turn ("fail" = 500). */
  const withCrm = (status: number | "drop", body: unknown, counts: Array<number | "fail"> = ["fail", "fail"]) => {
    const base = fetchMock.getMockImplementation()!;
    const posts: string[] = [];
    const sentIds: string[] = [];
    const reads: string[] = [];
    fetchMock.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      if (url.includes("/send-to-crm") && init?.method === "POST") {
        posts.push(url);
        sentIds.push((JSON.parse(init.body ?? "{}") as { requestId?: string }).requestId ?? "");
        if (status === "drop") return Promise.reject(new TypeError("Failed to fetch"));
        return Promise.resolve(new Response(JSON.stringify(body), { status }));
      }
      if (url.includes("/send-to-crm")) {
        reads.push(url);
        const c = counts[reads.length - 1] ?? "fail";
        return Promise.resolve(c === "fail" ? new Response(JSON.stringify({ error: "x" }), { status: 500 }) : new Response(JSON.stringify({ deliveries: c })));
      }
      return base(url, init);
    });
    return Object.assign(posts, { sentIds, reads });
  };
  const press = async (name = "Send to CRM") => {
    fireEvent.click(screen.getByRole("button", { name }));
  };
  it("sends the call once and says where it went; the button can't send it twice", async () => {
    const posts = withCrm(200, { queued: 1 });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    expect(await screen.findByText(/Sent to your CRM/)).toBeTruthy();
    const sent = screen.getByRole("button", { name: "Sent to CRM" }) as HTMLButtonElement;
    expect(sent.disabled).toBe(true);
    expect([...posts]).toEqual(["/api/coach/remote/s1/send-to-crm"]);
    expect(posts.reads).toEqual([]);
  });
  it("no CRM connected: the rep reads the server's plain reason and can try again", async () => {
    withCrm(409, { error: "Your company hasn't connected a CRM yet." });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    expect(await screen.findByText("Your company hasn't connected a CRM yet.")).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Send to CRM" }) as HTMLButtonElement).disabled).toBe(false));
  });
  // Supervisor round 28: every press queues another delivery, so "try again" after no answer sent the call twice.
  // Cross-exam round 35: the press is looked up by its own id, so a colleague's send of the call is not counted.
  it("no answer, and this press is queued: it says it was sent, and the read asked for this press alone", async () => {
    const posts = withCrm("drop", null, [1]);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    expect(await screen.findByText(/the server's answer was lost, but the delivery is queued/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sent to CRM" }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts).toHaveLength(1);
    expect(posts.sentIds[0]).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(posts.reads).toEqual([`/api/coach/remote/s1/send-to-crm?requestId=${encodeURIComponent(posts.sentIds[0]!)}`]);
  });
  // Cross-exam round 35: a POST still running on the server is not in the queue yet; "not sent, try again" was false
  // and its press sent the call twice.
  it("no answer and not queued yet: never 'not sent'; Check again finds it later and nothing is sent twice", async () => {
    const posts = withCrm("drop", null, [0, 1]);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    const note = await screen.findByText(/not in the queue yet, but it may still be on its way/);
    expect(note.getAttribute("role")).toBe("status");
    expect(note.textContent).not.toMatch(/not sent|try again/i);
    expect(screen.queryByRole("button", { name: "Send to CRM" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send again anyway" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/the server's answer was lost, but the delivery is queued/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sent to CRM" }) as HTMLButtonElement).disabled).toBe(true);
    expect(posts).toHaveLength(1);
    expect(posts.reads).toHaveLength(2);
    expect(posts.reads.every((u) => u.endsWith(`?requestId=${encodeURIComponent(posts.sentIds[0]!)}`))).toBe(true);
  });
  it("no answer and the count cannot be read: says to look in the CRM first, and sending again is a deliberate press", async () => {
    const posts = withCrm("drop", null);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    const note = await screen.findByText(/may have been sent, and that could not be checked\. Look in your CRM first/);
    expect(note.textContent).not.toMatch(/try again/i);
    expect(screen.queryByRole("button", { name: "Send to CRM" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send again anyway" })).toBeTruthy();
    expect(posts).toHaveLength(1);
  });
  // Cross-exam round 37, D6: only the latest press's id was kept, so Check again missed an earlier press that landed later.
  it("two lost presses: Check again looks for both, and the earlier one found means it went", async () => {
    const reads: string[] = [];
    const sentIds: string[] = [];
    let earlierLanded = false;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      if (url.includes("/send-to-crm") && init?.method === "POST") {
        sentIds.push((JSON.parse(init.body ?? "{}") as { requestId?: string }).requestId ?? "");
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      if (url.includes("/send-to-crm")) {
        reads.push(url);
        const first = url.endsWith(`?requestId=${encodeURIComponent(sentIds[0] ?? "")}`);
        return Promise.resolve(new Response(JSON.stringify({ deliveries: first && earlierLanded ? 1 : 0 })));
      }
      return base(url, init);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    await screen.findByText(/not in the queue yet/);
    await press("Send again anyway");
    await waitFor(() => expect(sentIds).toHaveLength(2));
    await screen.findByText(/not in the queue yet/);
    earlierLanded = true;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/the server's answer was lost, but the delivery is queued/)).toBeTruthy();
    expect(reads.some((u) => u.endsWith(`?requestId=${encodeURIComponent(sentIds[0]!)}`))).toBe(true);
  });
  // Cross-exam round 39, survivor 11: a refusal after an earlier lost press must not read as plain "failed", since the
  // earlier press may still have gone.
  it("a refusal after an earlier lost press keeps Check again and says the earlier press may have gone", async () => {
    let n = 0;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      if (url.includes("/send-to-crm") && init?.method === "POST") {
        n += 1;
        if (n === 1) return Promise.reject(new TypeError("Failed to fetch"));
        return Promise.resolve(new Response(JSON.stringify({ error: "Your company's CRM connection is paused." }), { status: 409 }));
      }
      if (url.includes("/send-to-crm")) return Promise.resolve(new Response(JSON.stringify({ deliveries: 0 })));
      return base(url, init);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    await screen.findByText(/not in the queue yet/);
    await press("Send again anyway");
    expect(await screen.findByText("Your company's CRM connection is paused. An earlier press may still have gone: press Check again before sending.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to CRM" })).toBeNull();
  });
  // Supervisor round 37: past the send route's time limit, nothing queued for any lost press truthfully means not sent.
  it("past the send route's time limit, a count of 0 says it was not sent and offers Send to CRM", async () => {
    const realNow = Date.now.bind(Date);
    withCrm("drop", null, [0, 0]);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    await screen.findByText(/not in the queue yet/);
    const spy = vi.spyOn(Date, "now").mockImplementation(() => realNow() + 311_000);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText("It was not sent: the delivery never reached the queue. You can send it again.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Send to CRM" })).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
  it("a gateway page with no sentence is the same as no answer", async () => {
    withCrm(504, {});
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    await press();
    expect(await screen.findByText(/may have been sent, and that could not be checked/)).toBeTruthy();
  });
});

describe("MacroCallView Coaching: Try again re-reads only what failed (cross-exam 2026-12-24)", () => {
  it("a failed score is read again; the review that loaded is not read again", async () => {
    let scoreReads = 0;
    let reviewReads = 0;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (url.includes("pitch-score")) {
        scoreReads += 1;
        if (scoreReads === 1) return json({ error: "boom" }, false);
      }
      if (url.includes("/review?")) reviewReads += 1;
      return base(url, init);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    await screen.findByText("Needs it live before March");
    fireEvent.click(screen.getByRole("tab", { name: "Coaching" }));
    await screen.findByText(/couldn.t load the score/i);
    const reviewsBefore = reviewReads;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.click(await screen.findByRole("button", { name: "Score and this call's skills" }));
    expect(await screen.findByLabelText("Score 82 out of 100")).toBeTruthy();
    expect(screen.queryByText(/couldn.t load the score/i)).toBeNull();
    expect(scoreReads).toBe(2);
    expect(reviewReads).toBe(reviewsBefore);
  });

  it("a reload after a next-call date that fails keeps the notes and says they may be out of date (supervisor 2026-12-24)", async () => {
    brief = { ...BRIEF, prospect: { id: "pr1", name: "Betty", nextCallDate: null } } as unknown as typeof BRIEF;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (url.includes("/prospects/pr1") && init?.method === "POST") {
        failing = ["/brief"];
        return json({ ok: true });
      }
      return base(url, init);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Next Meeting" }));
    const date = (await screen.findByText(/Next call with Betty/)).querySelector("input") as HTMLInputElement;
    fireEvent.change(date, { target: { value: "2027-01-05" } });
    // The fake failure answers { error: "boom" }, the route's own sentence, so the notice leads with it.
    expect(await screen.findByText(/boom What is shown is from the last load/)).toBeTruthy();
    expect(screen.getByText(/Next call with Betty/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this call.s notes/)).toBeNull();
    failing = [];
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/What is shown is from the last load/)).toBeNull());
  });

  it("a refused first read says the route's sentence, and a signed-out one says to sign in again (supervisor round 5)", async () => {
    const base = fetchMock.getMockImplementation()!;
    let answer: unknown = { ok: false, status: 404, json: () => Promise.resolve({ error: "Call not found." }) };
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (url.endsWith("/brief") && !init?.method) return Promise.resolve(answer);
      return base(url, init);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    expect(await screen.findByText("Couldn't load this call's notes: Call not found.")).toBeTruthy();
    answer = { ok: false, status: 502, json: () => Promise.reject(new SyntaxError("<")) };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Call not found/)).toBeNull());
    expect(screen.getByText(/^Couldn't load this call's notes\./)).toBeTruthy();
    answer = { ok: false, status: 401, json: () => Promise.resolve({ error: "Not authenticated." }) };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Couldn't load this call's notes: Your sign-in has ended\. Sign in again\./)).toBeTruthy();
    // Signed out: the line offers Sign in (a new tab, supervisor round 7), and Try again stays beside it for when the
    // sign-in there is done (supervisor round 17, 2026-12-24).
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    // The notes are never read from a cache: a reload after a save must see the save.
    const reads = fetchMock.mock.calls.filter(([u, i]) => String(u).endsWith("/brief") && !(i as { method?: string } | undefined)?.method);
    expect(reads.length).toBe(3);
    for (const [, i] of reads) expect(i).toEqual({ cache: "no-store" });
  });

  // Two next-call dates in a row start two reloads; the first is held and lands last (cross-exam round 5).
  const overlap = async (late: "answer" | "fail") => {
    brief = { ...BRIEF, prospect: { id: "pr1", name: "Betty", nextCallDate: null } } as unknown as typeof BRIEF;
    const base = fetchMock.getMockImplementation()!;
    let reads = 0;
    let release: (() => void) | null = null;
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (url.includes("/prospects/pr1") && init?.method === "POST") return json({ ok: true });
      if (url.endsWith("/brief") && !init?.method) {
        reads += 1;
        if (reads === 2) {
          const stale = { ...brief, brief: { ...BRIEF.brief, keyPoints: [{ text: "Stale point", seq: 2 }] } };
          return new Promise((r) => { release = () => r(late === "answer" ? { ok: true, status: 200, json: () => Promise.resolve(stale) } : { ok: false, status: 500, json: () => Promise.resolve({}) }); });
        }
        if (reads >= 3) return json({ ...brief, brief: { ...BRIEF.brief, keyPoints: [{ text: "Fresh point", seq: 2 }] } });
      }
      return base(url, init);
    });
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Next Meeting" }));
    const date = (await screen.findByText(/Next call with Betty/)).querySelector("input") as HTMLInputElement;
    fireEvent.change(date, { target: { value: "2027-01-05" } });
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.change(date, { target: { value: "2027-01-06" } });
    await waitFor(() => expect(reads).toBe(3));
    await new Promise((r) => setTimeout(r, 20));
    release!();
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(screen.getByRole("tab", { name: "Highlights" }));
  };
  it("an older notes reload that answers last does not replace the newer notes", async () => {
    await overlap("answer");
    expect(await screen.findByText(/Fresh point/)).toBeTruthy();
    expect(screen.queryByText(/Stale point/)).toBeNull();
  });
  it("an older notes reload that fails last puts no refresh line over the newer notes", async () => {
    await overlap("fail");
    expect(await screen.findByText(/Fresh point/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t refresh this call.s notes/)).toBeNull();
  });
});

// The call brief, short and plain (founder 2026-12-24, from the client and the referrer: "too long and AI", "a collapse
// button for minimize").
describe("MacroCallView call brief", () => {
  const LONG = "**Overview.** " + "Ben runs a gate shop and wants a second rep. ".repeat(20);
  const serveSummary = (first: string, rewrite: () => Promise<unknown>) => {
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
      if (url.includes("/summarize?only=summary") && init?.method === "POST") return rewrite();
      if (url.includes("/summarize")) return json({ summary: first });
      return base(url, init);
    });
  };
  beforeEach(() => window.localStorage.clear());

  it("a long brief opens minimized without its markup, and Show full brief / Minimize toggle it and are remembered", async () => {
    serveSummary(LONG, () => json({}));
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    const text = await screen.findByText(/^Overview\. Ben runs a gate shop/);
    expect(text.textContent).not.toContain("**");
    expect(text.className).toContain("line-clamp-3");
    fireEvent.click(screen.getByRole("button", { name: "Show full brief" }));
    expect(text.className).not.toContain("line-clamp-3");
    expect(window.localStorage.getItem("elostate.callBrief.open")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    expect(text.className).toContain("line-clamp-3");
    expect(window.localStorage.getItem("elostate.callBrief.open")).toBe("0");
  });

  it("a short brief shows in full with no buttons", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    const text = await screen.findByText("Betty wants Acme live before March.");
    expect(text.className).not.toContain("line-clamp-3");
    expect(screen.queryByRole("button", { name: "Show full brief" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rewrite it shorter" })).toBeNull();
  });

  it("an old long brief can be rewritten shorter, and the short one replaces it", async () => {
    serveSummary(LONG, () => json({ summary: "Ben wants a second rep by March." }));
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rewrite it shorter" }));
    expect(await screen.findByText("Ben wants a second rep by March.")).toBeTruthy();
    expect(screen.queryByText(/^Overview\./)).toBeNull();
    expect(screen.queryByRole("button", { name: "Rewrite it shorter" })).toBeNull();
  });

  it("a rewrite that fails says why and keeps the brief", async () => {
    serveSummary(LONG, () => Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({ error: "Writing the brief took too long. Try again in a moment." }) }));
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rewrite it shorter" }));
    expect(await screen.findByText("Writing the brief took too long. Try again in a moment.")).toBeTruthy();
    expect(screen.getByText(/^Overview\. Ben runs a gate shop/)).toBeTruthy();
  });

  // Supervisor round 20: a sign-in that ended said the route's raw "Not authenticated." here alone.
  it("a rewrite refused because the sign-in ended says the one signed-out sentence", async () => {
    serveSummary(LONG, () => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: "Not authenticated." }) }));
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rewrite it shorter" }));
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
    expect(screen.queryByText("Not authenticated.")).toBeNull();
  });
});
