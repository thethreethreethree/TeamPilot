// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor B2 (round 27). The CRM account page showed "Not sure it went through — check before trying again" after a
 * write with no answer, but nothing read the account again, so the check found nothing new and the person saved twice
 * (for Generate, a second invoice: the route has no duplicate guard). Each write now reads the account again on no
 * answer. The reload keeps the page mounted, so a typed note or contact survives, and a reload that fails says so.
 */
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: toastError, info: vi.fn(), warn: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "acc1" }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import CrmAccountDetailPage from "../crm/[id]/page";
import { UNSURE_TITLE } from "@/lib/http/fetchJson";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastError.mockReset();
});

const T = "2026-12-01T00:00:00Z";
const account = {
  id: "acc1", companyId: "co1", lifecycleStage: "trial", lifecycleChangedAt: null, source: "invited", sourceNote: null, accountOwnerUserId: null,
  healthScore: null, healthReason: null, industry: null, sizeBracket: null, region: null, primaryContactEmail: null, billingStatus: "none",
  isTestAccount: false, createdAt: T, updatedAt: T,
};
const detail = (extra: Record<string, unknown> = {}) => ({ account, subscription: null, subscriptions: [], contacts: [], notes: [], invoices: [], activity: [], ...extra });
const ok = (b: unknown) => Promise.resolve(new Response(JSON.stringify(b), { status: 200 }));
const down = () => Promise.reject(new TypeError("Failed to fetch"));

/** First read: `first`; every later read: `later` (a detail, or "down"). Every write gets no answer. */
function serve(first: unknown, later: unknown | "down") {
  const reads = { n: 0 };
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") return down();
    reads.n++;
    if (reads.n === 1) return ok(first);
    // A real reload takes a moment. Answering at once let React fold "loading" and "done" into one render, which hid a
    // spinner that unmounts the open forms; the pause lets the loading state render, as it does in a browser.
    return new Promise((r) => setTimeout(r, 30)).then(() => (later === "down" ? down() : ok(later)));
  }));
  return reads;
}
const tab = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("CRM account: a write with no answer reads the account again", () => {
  // Round 36: a note the re-read finds was saved, so the box empties and says so, rather than holding words that are
  // already posted under an unsure toast.
  it("add note: the note that landed shows, the box empties, and it says the note was saved", async () => {
    const note = { id: "n1", accountId: "acc1", authorUserId: null, body: "Called the CTO", pinned: false, createdAt: T, updatedAt: T };
    const reads = serve(detail(), detail({ notes: [note] }));
    render(<CrmAccountDetailPage />);
    await tab("Notes");
    fireEvent.change(screen.getByLabelText("Internal note about this account"), { target: { value: "Called the CTO" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => expect(reads.n).toBe(2));
    await waitFor(() => expect(screen.getAllByText("Called the CTO").length).toBeGreaterThan(0));
    await waitFor(() => expect((screen.getByLabelText("Internal note about this account") as HTMLTextAreaElement).value).toBe(""));
    expect(screen.getByRole("status").textContent).toMatch(/Saved\. The answer was lost on the way back, but the note is in the list\./);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("generate invoice: the invoice that landed shows before anyone presses again", async () => {
    const inv = { id: "i1", accountId: "acc1", subscriptionId: null, invoiceNumber: "INV-7001", status: "not_collecting", amountCents: 5000, currency: "usd", periodStart: T, periodEnd: T, issuedAt: T, dueAt: null, paidAt: null, stripeInvoiceId: null, createdAt: T };
    const reads = serve(detail(), detail({ invoices: [inv] }));
    render(<CrmAccountDetailPage />);
    await tab("Subscription");
    fireEvent.change(screen.getByLabelText("Stub invoice amount (USD)"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => expect(reads.n).toBe(2));
    expect(await screen.findByText("INV-7001")).toBeTruthy();
  });

  it("add contact: the contact list is read again, and a contact that landed closes the form and says so", async () => {
    const c = { id: "c1", accountId: "acc1", fullName: "Dana Reyes", email: null, role: null, isPrimary: false, isDecisionMaker: false, notes: null, lastContactedAt: null, createdAt: T, updatedAt: T };
    const reads = serve(detail(), detail({ contacts: [c] }));
    render(<CrmAccountDetailPage />);
    await tab("Contacts");
    fireEvent.click(screen.getByRole("button", { name: /Add contact/ }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Dana Reyes" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(reads.n).toBe(2));
    await waitFor(() => expect(screen.getByText(/Contacts \(1\)/)).toBeTruthy());
    expect(await screen.findByText(/Added\. The answer was lost on the way back, but the contact is in the list\./)).toBeTruthy();
    expect(screen.queryByLabelText("Full name")).toBeNull();
  });

  it("remove contact: the list is read again, so a contact that is gone no longer shows", async () => {
    const c = { id: "c1", accountId: "acc1", fullName: "Dana Reyes", email: null, role: null, isPrimary: false, isDecisionMaker: false, notes: null, lastContactedAt: null, createdAt: T, updatedAt: T };
    const reads = serve(detail({ contacts: [c] }), detail());
    render(<CrmAccountDetailPage />);
    await tab("Contacts");
    fireEvent.click(screen.getByRole("button", { name: "Remove contact" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(reads.n).toBe(2));
    await waitFor(() => expect(screen.queryByText("Dana Reyes")).toBeNull());
  });

  it.each([
    ["lifecycle", async () => fireEvent.click(await screen.findByRole("button", { name: "Paying" }))],
    ["subscription", async () => { await tab("Subscription"); fireEvent.click(screen.getByRole("button", { name: "Save subscription" })); }],
    ["profile", async () => { fireEvent.click(await screen.findByRole("button", { name: "Edit" })); fireEvent.click(screen.getByRole("button", { name: "Save" })); }],
  ])("%s: the account is read again", async (_name, act) => {
    const reads = serve(detail(), detail());
    render(<CrmAccountDetailPage />);
    await act();
    await waitFor(() => expect(reads.n).toBe(2));
    expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, expect.any(String));
  });

  it("a reload that fails too keeps the page, the typed note, and says the page may be out of date", async () => {
    const reads = serve(detail(), "down");
    render(<CrmAccountDetailPage />);
    await tab("Notes");
    fireEvent.change(screen.getByLabelText("Internal note about this account"), { target: { value: "Renewal in March" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => expect(reads.n).toBe(2));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect((screen.getByLabelText("Internal note about this account") as HTMLTextAreaElement).value).toBe("Renewal in March");
    expect(screen.queryByText(/Couldn.t load this account/)).toBeNull();
  });
});
