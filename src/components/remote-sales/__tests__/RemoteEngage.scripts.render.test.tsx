// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/** Engage Today, call scripts (C-ENG-53): a call step offers the scripts for the contact's role first; one opens filled
 *  for the person and closes; an email step offers none. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const item = (id: string, kind: "call" | "email") => ({
  enrolmentId: id, flowName: "Outreach", prospectId: `p-${id}`, dealName: "Acme renewal", contactName: "Dana Reyes", contactTitle: "VP of Operations", contactEmail: null, contactPhone: "+1 555 0100",
  state: "active", stepIndex: 0, stepCount: 1, step: { kind, delay: { amount: 0, unit: "business_days" }, title: `${kind} step`, subject: `${kind} step`, text: "" },
  vars: { name: "Dana Reyes", company: "Acme", deal: "Acme renewal", myName: "Sam", myManager: null },
  overdue: false, dueAt: new Date().toISOString(),
});
const templates = [
  { id: "s1", kind: "script", name: "CFO pricing", subject: null, body: "Talk money", persona: "CFO", isCompany: true, mine: false, updatedAt: "2026-12-13T00:00:00Z" },
  { id: "s2", kind: "script", name: "Ops discovery", subject: null, body: "Hi {first_name}, how does {company} plan shifts?", persona: "VP Operations", isCompany: false, mine: true, updatedAt: "2026-12-13T00:00:00Z" },
  { id: "t1", kind: "template", name: "After demo", subject: "Next", body: "Hi", persona: null, isCompany: true, mine: false, updatedAt: "2026-12-13T00:00:00Z" },
];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function serve(items: unknown[]) {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(
    String(u).includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : String(u).includes("/templates") ? { templates } : String(u).includes("/api/team") ? { members: [] } : { flows: [] },
  ))));
}

describe("Engage — call scripts", () => {
  it("offers the role's scripts first, opens one filled for the person, and closes it", async () => {
    serve([item("e1", "call")]);
    render(<RemoteEngage />);
    const pick = (await screen.findByLabelText("Open a call script")) as HTMLSelectElement;
    expect(within(pick).getByText("Open a script (1 for VP of Operations)…")).toBeTruthy();
    const groups = pick.querySelectorAll("optgroup");
    expect([...groups].map((g) => g.label)).toEqual(["For VP of Operations", "Other scripts"]);
    expect([...groups].map((g) => [...g.querySelectorAll("option")].map((o) => o.textContent))).toEqual([["Ops discovery"], ["CFO pricing — for CFO"]]);
    expect(within(pick).queryByText("After demo")).toBeNull();
    fireEvent.change(pick, { target: { value: "s2" } });
    const panel = screen.getByRole("region", { name: "Call script" });
    expect(within(panel).getByText("Hi Dana, how does Acme plan shifts?")).toBeTruthy();
    expect(within(panel).getByText("For VP Operations")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Close the script" }));
    expect(screen.queryByRole("region", { name: "Call script" })).toBeNull();
  });
  it("an email step offers no scripts", async () => {
    serve([item("e2", "email")]);
    render(<RemoteEngage />);
    expect(await screen.findByText("email step")).toBeTruthy();
    expect(screen.queryByLabelText("Open a call script")).toBeNull();
  });
});
