// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Today (plan E1). Pinned: due steps show with their filled text; an email step opens the rep's own mail app
 * (a mailto link, nothing sent from here) and says so when the contact has no address; a call step can't be logged
 * without an outcome, and logging sends that outcome.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const past = new Date(Date.now() - 3_600_000).toISOString();
const item = (o: Record<string, unknown>) => ({
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme renewal", contactName: "Dana Smith", contactTitle: "VP",
  contactEmail: "dana@example.com", contactPhone: "+1 555 010 0123", state: "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Following up, Dana", text: "Hi Dana,\nthanks" },
  dueAt: past, overdue: true, ...o,
});
const outcomes = [{ key: "follow_up", label: "Follow up", connected: true, sentiment: "positive" }];
let serveTemplates: unknown[] = [];
function serve(items: unknown[]) {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }));
    }
    if (String(url).includes("/templates")) return new Response(JSON.stringify({ templates: serveTemplates }));
    if (String(url).includes("/brief")) return new Response(JSON.stringify({ available: true, brief: { standing: "", happened: [], risks: [], next: [{ text: "Send the pricing sheet", cites: [] }] }, stale: false }));
    return new Response(JSON.stringify(String(url).includes("/enrolments") ? { items, outcomes, viewerId: "me" } : { flows: [] }));
  }));
  return posts;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // A card's draft and typed note are kept in this tab (draftKeep): each test starts with none.
  window.sessionStorage.clear();
});

describe("Engage → Today", () => {
  it("an email step opens the rep's own mail app with the filled subject and text", async () => {
    serve([item({})]);
    render(<RemoteEngage />);
    expect(await screen.findByText("Following up, Dana")).toBeTruthy();
    const link = screen.getByText("Open in email").closest("a")!;
    expect(link.getAttribute("href")).toBe(`mailto:${encodeURIComponent("dana@example.com")}?subject=${encodeURIComponent("Following up, Dana")}&body=${encodeURIComponent("Hi Dana,\nthanks")}`);
  });
  it("no email address: says so instead of a link", async () => {
    serve([item({ contactEmail: null })]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/No email address on this contact/)).toBeTruthy();
    expect(screen.queryByText("Open in email")).toBeNull();
  });
  it("a call can't be logged without an outcome; logging sends it", async () => {
    const posts = serve([item({ step: { kind: "call", delay: { amount: 0, unit: "hours" }, title: "Call", subject: "Call Dana", text: "" } })]);
    render(<RemoteEngage />);
    const log = (await screen.findByText("Log the call")) as HTMLButtonElement;
    expect(log.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("How the call went"), { target: { value: "follow_up" } });
    expect(log.disabled).toBe(false);
    fireEvent.click(log);
    await waitFor(() => expect(posts).toContainEqual({ action: "step", enrolmentId: "e1", kind: "complete_step", outcome: "follow_up" }));
  });
  it("nothing to do: says how to start", async () => {
    serve([]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/Nothing to do yet/)).toBeTruthy();
  });
  it("Snooze sends the length and no note; a snoozed step says until when (0425, F26.3)", async () => {
    const posts = serve([item({})]);
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Note"), { target: { value: "left a message" } });
    fireEvent.change(screen.getByLabelText("Snooze this step"), { target: { value: "3" } });
    await waitFor(() => expect(posts).toContainEqual({ action: "step", enrolmentId: "e1", kind: "snooze", days: 3 }));
    cleanup();
    serve([item({ overdue: false, dueAt: "2026-12-10T09:00:00Z", snoozedUntil: "2026-12-10T09:00:00Z" })]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/^Snoozed until /)).toBeTruthy();
  });
});


/** Phase 20c (F26.9): a flow opens to its steps; a count opens the people behind it, each linking their deal. */
describe("Engage → Analytics, step by step", () => {
  it("opens a flow's steps and the people who skipped a step", async () => {
    const steps = {
      flow: { name: "After the call" },
      steps: [{
        index: 1, kind: "email", title: "Mail", done: 2, skipped: 1, calls: 0, connected: 0, connectRate: null, meetings: 0, replied: 0, optedOut: 0,
        people: { done: { people: [], more: false }, skipped: { people: [{ enrolmentId: "e2", contactName: "Ravi Patel", prospectId: "d2", dealName: "Beta" }], more: false }, connected: { people: [], more: false }, meetings: { people: [], more: false }, replied: { people: [], more: false }, opted_out: { people: [], more: false } },
      }],
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/stats/steps")) return new Response(JSON.stringify(steps));
      if (u.includes("/engage/stats")) return new Response(JSON.stringify({ byFlow: [{ key: "f1", name: "After the call", people: 3, stepsDone: 2, emails: 2, calls: 0, connectRate: null, meetings: 0, replies: 0, optOuts: 0 }], byRep: [], viewerId: "me" }));
      if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], viewerId: "me", flows: [] }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(screen.getByRole("tab", { name: /analytics/i }));
    fireEvent.click(await screen.findByRole("button", { name: /After the call/ }));
    expect(await screen.findByText(/After the call — step by step/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Skipped at step 2: 1 — show who/ }));
    expect(screen.getByText(/Skipped at step 2 — 1 person/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Beta" }).getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d2");
  });
  it("says people are counted in the period chosen, and a quiet period isn't 'no one has ever been in a flow' (review 2026-12-20)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/engage/stats")) return new Response(JSON.stringify({ byFlow: [], byRep: [], viewerId: "me" }));
      return new Response(JSON.stringify({ members: [], items: [], outcomes: [] }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(screen.getByRole("tab", { name: /analytics/i }));
    expect(await screen.findByText("No one was enrolled in a flow or worked a step in the last 30 days.")).toBeTruthy();
  });
  it("a failed step read says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/stats/steps")) return new Response("{}", { status: 500 });
      if (u.includes("/engage/stats")) return new Response(JSON.stringify({ byFlow: [{ key: "f1", name: "After the call", people: 1, stepsDone: 0, emails: 0, calls: 0, connectRate: null, meetings: 0, replies: 0, optOuts: 0 }], byRep: [], viewerId: "me" }));
      return new Response(JSON.stringify({ members: [], items: [], outcomes: [] }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(screen.getByRole("tab", { name: /analytics/i }));
    fireEvent.click(await screen.findByRole("button", { name: /After the call/ }));
    expect(await screen.findByText(/Couldn.t load this flow.s steps/)).toBeTruthy();
  });
});

describe("Engage → Today · do not contact (0465, C-ENG-23)", () => {
  it("a person who asked not to be contacted: no send or call links, one button takes them out of the flow", async () => {
    const posts = serve([item({ doNotContact: true })]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/asked not to be contacted/)).toBeTruthy();
    expect(screen.queryByText("Open in email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark sent" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Take them out of this flow" }));
    await waitFor(() => expect(posts).toContainEqual({ action: "step", enrolmentId: "e1", kind: "remove" }));
  });
  it("couldn't be checked: says so and holds back sending and calling (review 2026-12-14)", async () => {
    serve([item({ doNotContact: null })]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/Couldn.t check whether Dana Smith asked not to be contacted, so sending and calling are held back/)).toBeTruthy();
    expect(screen.queryByText("Open in email")).toBeNull();
  });
  it("couldn't be checked: Try again asks again, and a check that now works lets the step go ahead (2026-12-24 sweep)", async () => {
    let checked: boolean | null = null;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/enrolments")) return new Response(JSON.stringify({ items: [item({ doNotContact: checked })], outcomes, viewerId: "me" }));
      if (String(url).includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
      return new Response(JSON.stringify({ flows: [] }));
    }));
    render(<RemoteEngage />);
    await screen.findByText(/Couldn.t check whether Dana Smith asked not to be contacted/);
    expect(screen.queryByText(/Reload/)).toBeNull();
    checked = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Open in email")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t check whether/)).toBeNull();
  });
  it("couldn't be checked twice: the line says the second check failed too", async () => {
    serve([item({ doNotContact: null })]);
    render(<RemoteEngage />);
    await screen.findByText(/Couldn.t check whether Dana Smith/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    expect(screen.queryByText("Open in email")).toBeNull();
  });
});

describe("Engage → Today · templates (C-ENG-17/18)", () => {
  it("a picked template fills subject and text for the person; a snippet adds to the end; the mail link carries both", async () => {
    serveTemplates = [
      { id: "t1", kind: "template", name: "After demo", subject: "Next steps for {company}", body: "Hi {first_name},\nas promised", isCompany: true, mine: false, updatedAt: "x" },
      { id: "s1", kind: "snippet", name: "Sign-off", subject: null, body: "Thanks, {my_name}", isCompany: false, mine: true, updatedAt: "x" },
    ];
    serve([item({ vars: { name: "Dana Smith", company: "Acme", deal: "Acme renewal", myName: "Ana", myManager: null } })]);
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Use a template"), { target: { value: "t1" } });
    expect((screen.getByLabelText("Email subject") as HTMLInputElement).value).toBe("Next steps for Acme");
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hi Dana,\nas promised");
    fireEvent.change(screen.getByLabelText("Add a snippet"), { target: { value: "s1" } });
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hi Dana,\nas promised\n\nThanks, Ana");
    const href = screen.getByText("Open in email").closest("a")!.getAttribute("href")!;
    expect(href).toContain(`subject=${encodeURIComponent("Next steps for Acme")}`);
    expect(href).toContain(encodeURIComponent("Thanks, Ana"));
    serveTemplates = [];
  });
  it("0553: marking the email sent after picking a template sends which template it was; without one, none", async () => {
    serveTemplates = [{ id: "t1", kind: "template", name: "After demo", subject: "Next", body: "Hi {first_name}", isCompany: true, mine: false, updatedAt: "x" }];
    const posts = serve([item({})]);
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Use a template"), { target: { value: "t1" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark sent" }));
    await waitFor(() => expect(posts).toContainEqual({ action: "step", enrolmentId: "e1", kind: "complete_step", templateId: "t1" }));
    cleanup();
    const posts2 = serve([item({})]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark sent" }));
    await waitFor(() => expect(posts2).toContainEqual({ action: "step", enrolmentId: "e1", kind: "complete_step" }));
    serveTemplates = [];
  });
});

describe("Engage → Today · call brief beside the draft (C-ENG-17)", () => {
  it("opens the deal brief and adds a next step to the email", async () => {
    serve([item({ vars: { name: "Dana Smith", company: "Acme", deal: "Acme renewal", myName: "Ana", myManager: null } })]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Call brief" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add to the email: Send the pricing sheet" }));
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toMatch(/\n\nSend the pricing sheet$/);
    expect(screen.getByLabelText("Email subject")).toBeTruthy();
  });
});
