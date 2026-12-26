// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 61: an Engage step's Note box was wiped when its card remounted (snoozing moves it to "Coming up and
 * paused"; By deal / By account regroups the list), though words typed and not sent are never to be thrown away. The note
 * is now kept with the card's draft. A note sent with a pause is saved on the step, so it is not kept to be sent twice.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";
import { keepDraft, readKeptDraft } from "@/lib/coach/remote/engage/draftKeep";

const PREFIX = "elostate-engage-draft:";
type Over = { snoozed?: boolean; paused?: boolean; enrolmentId?: string; prospectId?: string; dealName?: string };
const item = (o: Over = {}) => ({
  enrolmentId: o.enrolmentId ?? "e1", flowName: "After the call", prospectId: o.prospectId ?? "d1", dealName: o.dealName ?? "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: o.paused ? "paused" : "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: o.snoozed ? new Date(Date.now() + 3 * 86_400_000).toISOString() : new Date(Date.now() - 60_000).toISOString(), overdue: !o.snoozed && !o.paused,
  snoozedUntil: o.snoozed ? new Date(Date.now() + 3 * 86_400_000).toISOString() : null,
});
function serve(items: () => unknown[], onPost?: (b: { kind?: string; note?: string }) => void) {
  const posts: Array<{ kind?: string; note?: string }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as { kind?: string; note?: string };
      posts.push(b);
      onPost?.(b);
      return new Response(JSON.stringify({ ok: true }));
    }
    if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: items(), outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
  return posts;
}
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); window.localStorage.clear(); });

describe("an Engage step's typed note is kept with its card (review round 61)", () => {
  it("survives a snooze, which does not send it", async () => {
    let snoozed = false;
    const posts = serve(() => [item({ snoozed })], (b) => { if (b.kind === "snooze") snoozed = true; });
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Note"), { target: { value: "Left a voicemail" } });
    fireEvent.change(screen.getByLabelText("Snooze this step"), { target: { value: "3" } });
    await screen.findByText(/Coming up and paused/);
    await waitFor(() => expect(screen.getByText(/Snoozed until/)).toBeTruthy());
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("Left a voicemail");
    expect(posts.find((p) => p.kind === "snooze")?.note).toBeUndefined();
  });
  it("survives By deal and By account", async () => {
    serve(() => [item(), item({ enrolmentId: "e2", prospectId: "d2", dealName: "Beta" })]);
    render(<RemoteEngage />);
    await screen.findAllByLabelText("Note");
    fireEvent.change(screen.getAllByLabelText("Note")[0]!, { target: { value: "Asked for pricing" } });
    fireEvent.click(screen.getByRole("button", { name: "By deal" }));
    await screen.findByRole("region", { name: "Acme" });
    expect(screen.getByDisplayValue("Asked for pricing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "By account" }));
    await waitFor(() => expect(screen.getByDisplayValue("Asked for pricing")).toBeTruthy());
  });
  it("a note sent with a pause is not kept, so it is not sent again", async () => {
    let paused = false;
    const posts = serve(() => [item({ paused })], (b) => { if (b.kind === "pause") paused = true; });
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Note"), { target: { value: "Out of office" } });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await screen.findByText(/Coming up and paused/);
    expect(posts.find((p) => p.kind === "pause")?.note).toBe("Out of office");
    await waitFor(() => expect(readKeptDraft("e1:0")).toBeNull());
    expect(screen.queryByDisplayValue("Out of office")).toBeNull();
  });
});

describe("draftKeep keeps a note alone (review round 61)", () => {
  const base = { draft: null, subject: null, paidShown: false, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null };
  it("a note with no draft is kept and read back; an empty one is forgotten", () => {
    expect(keepDraft("k", { ...base, note: "Typed" })).toBe(true);
    expect(readKeptDraft("k")?.note).toBe("Typed");
    keepDraft("k", { ...base, note: "" });
    expect(window.sessionStorage.getItem(`${PREFIX}k`)).toBeNull();
  });
  it("an entry kept before notes reads back with an empty note", () => {
    window.sessionStorage.setItem(`${PREFIX}old`, JSON.stringify({ ...base, draft: "D", savedAt: Date.now() }));
    expect(readKeptDraft("old")?.note).toBe("");
  });
});
