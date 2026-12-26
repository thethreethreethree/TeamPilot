// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * F24.3 preset recipients. Pinned: a step that copies the manager puts them in the mail app's CC (or BCC); with no
 * address, or a failed lookup, the screen says so instead of opening an email that quietly leaves them off; the flow
 * editor saves the choice on email steps and drops it when the step stops being an email.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const item = (o: Record<string, unknown>) => ({
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 1,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Hi Dana", text: "Hello" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true, ...o,
});
function serve(items: unknown[]) {
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }));
    }
    const u = String(url);
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
  return posts;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // Cross-exam round 60: a step card keeps its draft in this tab, so one test's draft must not reach the next.
  window.sessionStorage.clear();
});

describe("Engage — copy the manager (F24.3)", () => {
  it("allowed: CC fills the mail app's cc and says who is copied", async () => {
    serve([item({ copy: { how: "cc", email: "mo@example.com", failed: false } })]);
    render(<RemoteEngage />);
    const link = (await screen.findByText("Open in email")).closest("a")!;
    expect(link.getAttribute("href")).toBe(`mailto:${encodeURIComponent("dana@example.com")}?cc=${encodeURIComponent("mo@example.com")}&subject=Hi%20Dana&body=Hello`);
    expect(screen.getByText(/CCs the rep's manager \(mo@example.com\)/)).toBeTruthy();
  });
  it("BCC uses bcc", async () => {
    serve([item({ copy: { how: "bcc", email: "mo@example.com", failed: false } })]);
    render(<RemoteEngage />);
    expect((await screen.findByText("Open in email")).closest("a")!.getAttribute("href")).toContain(`?bcc=${encodeURIComponent("mo@example.com")}&`);
  });
  it("refused to hide it: no manager email, or a failed lookup, is said on the step", async () => {
    serve([item({ copy: { how: "cc", email: null, failed: false } }), item({ enrolmentId: "e2", copy: { how: "cc", email: null, failed: true } })]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/no manager email is set/)).toBeTruthy();
    expect(screen.getByText(/Couldn't look up the manager's email/)).toBeTruthy();
    for (const a of screen.getAllByText("Open in email")) expect(a.closest("a")!.getAttribute("href")).not.toMatch(/[?&]b?cc=/);
  });
  it("the editor saves CC on an email step and drops it when the step becomes a call", async () => {
    const posts = serve([]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Flows"));
    fireEvent.click(await screen.findByText("New flow"));
    fireEvent.change(screen.getByLabelText("Flow name"), { target: { value: "Intro" } });
    fireEvent.change(screen.getByLabelText("Step 1 copy"), { target: { value: "cc_manager" } });
    fireEvent.click(screen.getByText("Save flow"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect((posts[0]!.steps as Array<Record<string, unknown>>)[0]!.copy).toBe("cc_manager");
    fireEvent.click(await screen.findByText("New flow"));
    fireEvent.change(screen.getByLabelText("Flow name"), { target: { value: "Calls" } });
    fireEvent.change(screen.getByLabelText("Step 1 copy"), { target: { value: "bcc_manager" } });
    fireEvent.change(screen.getByLabelText("Step 1 kind"), { target: { value: "call" } });
    expect(screen.queryByLabelText("Step 1 copy")).toBeNull();
    fireEvent.click(screen.getByText("Save flow"));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect((posts[1]!.steps as Array<Record<string, unknown>>)[0]).not.toHaveProperty("copy");
  });
});

describe("Engage — AI draft of an email step (E32, F24.1)", () => {
  const serveDraft = (draftRes: Record<string, unknown>, status = 200) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/engage/draft")) return new Response(JSON.stringify(draftRes), { status });
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [item({})], outcomes: [], viewerId: "me" } : { flows: [] }));
    }));
  };
  it("allowed: the draft replaces the text, is editable, and is what Open in email sends", async () => {
    serveDraft({ draft: "Hi Dana,\nAs agreed, Tuesday.", citations: [], sessionId: "s1" });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Draft from the last call"));
    const box = (await screen.findByLabelText("Email draft")) as HTMLTextAreaElement;
    expect(box.value).toBe("Hi Dana,\nAs agreed, Tuesday.");
    fireEvent.change(box, { target: { value: "Hi Dana, see you Tuesday." } });
    expect(screen.getByText("Open in email").closest("a")!.getAttribute("href")).toContain(`body=${encodeURIComponent("Hi Dana, see you Tuesday.")}`);
    fireEvent.click(screen.getByText("Use the flow's text instead"));
    expect(screen.getByText("Open in email").closest("a")!.getAttribute("href")).toContain("body=Hello");
  });
  it("a draft given what the buyer opened names it for the rep; going back to the flow's text drops the line (C-ENG-20)", async () => {
    serveDraft({ draft: "Hi Dana,\nHappy to walk through the deck.", citations: [], sessionId: "s1", opened: ["Pricing deck", "", 3] });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Draft from the last call"));
    const line = await screen.findByText(/The draft was also told that someone on the buyer.s side opened “Pricing deck”, sent on this deal \(not necessarily this person\), and asked not to say it saw that\./);
    expect(line.getAttribute("role")).toBe("status");
    fireEvent.click(screen.getByText("Use the flow's text instead"));
    expect(screen.queryByText(/The draft was also told that someone/)).toBeNull();
  });
  it("a draft with nothing opened says nothing about opens", async () => {
    serveDraft({ draft: "Hi Dana,\nAs agreed, Tuesday.", citations: [], sessionId: "s1", opened: [] });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Draft from the last call"));
    await screen.findByLabelText("Email draft");
    expect(screen.queryByText(/The draft was also told that someone/)).toBeNull();
  });
  it("refused: suppressed or an error is said; the flow's text stays", async () => {
    serveDraft({ draft: null, suppressed: true });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Draft from the last call"));
    expect(await screen.findByText(/switched off for this account/)).toBeTruthy();
    expect(screen.queryByLabelText("Email draft")).toBeNull();
    cleanup();
    serveDraft({ error: "No call on this deal yet — a draft is written from the deal's last call." }, 409);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Draft from the last call"));
    expect(await screen.findByText(/No call on this deal yet/)).toBeTruthy();
  });
});

describe("Engage — reply logged on the deal (E34)", () => {
  it("the step says a reply was logged and points at They replied; without one, nothing", async () => {
    serve([item({ replyLoggedAt: new Date(Date.now() - 3_600_000).toISOString() }), item({ enrolmentId: "e2", replyLoggedAt: null })]);
    render(<RemoteEngage />);
    expect(await screen.findAllByText(/A reply or meeting was logged on this deal/)).toHaveLength(1);
  });
});

describe("Engage — contact taken off the deal (E37)", () => {
  it("the step names who was taken off and points at taking them out; on the deal, or finished, nothing", async () => {
    serve([
      item({ offDealAt: new Date(Date.now() - 3_600_000).toISOString() }),
      item({ enrolmentId: "e2", offDealAt: null }),
      item({ enrolmentId: "e3", state: "finished", offDealAt: new Date().toISOString() }),
    ]);
    render(<RemoteEngage />);
    const notes = await screen.findAllByText(/was taken off this deal/);
    expect(notes).toHaveLength(1);
    expect(notes[0]!.textContent).toMatch(/^Dana was taken off this deal .*take them out of this flow/);
  });
});
