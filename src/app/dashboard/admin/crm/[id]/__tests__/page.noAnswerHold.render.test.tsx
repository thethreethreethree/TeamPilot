// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Round 36: adding a contact, a note or a stub invoice with no answer said it may have gone through, and left the same
 * button live with the same input, so one more press made a second contact, note or invoice (a money record with no
 * duplicate guard). Now the account is read again: a new matching row means it landed. Otherwise a contact or note
 * waits until the input changes, and Generate turns into a deliberate "Generate again anyway".
 */
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "acc1" }) }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
const toastError = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));

import CrmAccountDetailPage from "../page";

const ACCOUNT = {
  id: "acc1", companyId: "co1", lifecycleStage: "pilot", lifecycleChangedAt: null, source: "self_serve", sourceNote: null,
  accountOwnerUserId: null, healthScore: 70, healthReason: null, industry: null, sizeBracket: null, region: null,
  primaryContactEmail: null, billingStatus: "not_collecting", isTestAccount: false, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
};
const state = { reads: 0, notes: [] as unknown[], contacts: [] as unknown[], invoices: [] as unknown[], afterFirst: {} as Record<string, unknown[]> };
type Answer = "drop" | { status: number; body: unknown } | (() => Promise<Response>);
let write: Answer = "drop";
const posts: string[] = [];

beforeEach(() => {
  state.reads = 0;
  state.notes = [];
  state.contacts = [];
  state.invoices = [];
  state.afterFirst = {};
  posts.length = 0;
  write = "drop";
  toastError.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(String(url));
      if (write === "drop") throw new TypeError("Failed to fetch");
      if (typeof write === "function") return write();
      return new Response(JSON.stringify(write.body), { status: write.status });
    }
    state.reads += 1;
    const pick = (k: "notes" | "contacts" | "invoices") => (state.reads > 1 && state.afterFirst[k] ? state.afterFirst[k] : state[k]);
    return new Response(JSON.stringify({ account: ACCOUNT, subscription: null, subscriptions: [], contacts: pick("contacts"), notes: pick("notes"), invoices: pick("invoices"), activity: [] }));
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openTab(name: string) {
  render(<CrmAccountDetailPage />);
  fireEvent.click(await screen.findByRole("button", { name }));
}

describe("CRM notes with no answer", () => {
  // A saved note unticks "Pin to top" with the box, so the next note is not pinned by accident.
  it("a note that saves empties the box and unticks Pin to top", async () => {
    write = { status: 200, body: { note: { id: "n9" } } };
    await openTab("Notes");
    fireEvent.change(screen.getByLabelText("Internal note about this account"), { target: { value: "Pinned one" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Pin to top" }));
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => expect((screen.getByLabelText("Internal note about this account") as HTMLTextAreaElement).value).toBe(""));
    expect((screen.getByRole("checkbox", { name: "Pin to top" }) as HTMLInputElement).checked).toBe(false);
  });

  const box = () => screen.getByLabelText("Internal note about this account") as HTMLTextAreaElement;
  const add = () => screen.getByRole("button", { name: "Add note" }) as HTMLButtonElement;

  it("holds Add note while the words are the ones sent, and a change frees it", async () => {
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price." } });
    fireEvent.click(add());
    expect(await screen.findByText("The server did not answer, so this note may have been saved. Check the notes below, then change the words to add it again.")).toBeTruthy();
    await waitFor(() => expect(state.reads).toBe(2));
    expect(add().disabled).toBe(true);
    expect(box().value).toBe("CTO is skeptical about price.");
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price; CEO is keen." } });
    expect(add().disabled).toBe(false);
  });

  it("a re-read that shows the note means it was saved: the box clears", async () => {
    state.afterFirst.notes = [{ id: "n1", accountId: "acc1", authorUserId: null, body: "CTO is skeptical about price.", pinned: false, createdAt: "2026-12-25T10:00:00Z", updatedAt: "2026-12-25T10:00:00Z" }];
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price." } });
    fireEvent.click(add());
    expect(await screen.findByText("Saved. The answer was lost on the way back, but the note is in the list.")).toBeTruthy();
    expect(box().value).toBe("");
    expect(screen.queryByText(/change the words to add it again/)).toBeNull();
  });

  it("a success keeps words typed while it saved", async () => {
    let answer: (r: Response) => void = () => {};
    write = () => new Promise<Response>((r) => (answer = r));
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "First note." } });
    fireEvent.click(add());
    fireEvent.change(box(), { target: { value: "Second note." } });
    answer(new Response(JSON.stringify({ ok: true })));
    await waitFor(() => expect(state.reads).toBe(2));
    expect(box().value).toBe("Second note.");
  });
});

describe("CRM contacts with no answer", () => {
  it("holds Add while the details are the ones sent; a re-read that shows the contact says it was added", async () => {
    await openTab("Contacts");
    fireEvent.click(screen.getByRole("button", { name: /Add contact/ }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Dana Reyes" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("The server did not answer, so this contact may have been added. Check the contacts, then change the details to add it again.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "CTO" } });
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a re-read that shows the contact means it was added: the form closes", async () => {
    state.afterFirst.contacts = [{ id: "c1", accountId: "acc1", fullName: "Dana Reyes", email: null, role: null, isPrimary: false, isDecisionMaker: false, notes: null, lastContactedAt: null, createdAt: "x", updatedAt: "x" }];
    await openTab("Contacts");
    fireEvent.click(screen.getByRole("button", { name: /Add contact/ }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Dana Reyes" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Added. The answer was lost on the way back, but the contact is in the list.")).toBeTruthy();
    expect(screen.queryByLabelText("Full name")).toBeNull();
  });
});

describe("CRM stub invoice with no answer", () => {
  it("turns Generate into a deliberate Generate again anyway, and a press sends it", async () => {
    await openTab("Subscription");
    fireEvent.change(screen.getByLabelText("Stub invoice amount (USD)"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByText("The server did not answer, so this invoice may have been made. Check the invoices below first: generating again makes a second one.")).toBeTruthy();
    write = { status: 200, body: { ok: true } };
    fireEvent.click(screen.getByRole("button", { name: "Generate again anyway" }));
    await waitFor(() => expect(posts.length).toBe(2));
    expect(await screen.findByRole("button", { name: "Generate" })).toBeTruthy();
  });

  it("a re-read that shows the invoice says it was made", async () => {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    state.afterFirst.invoices = [{ id: "i1", accountId: "acc1", subscriptionId: null, invoiceNumber: "INV-1", status: "not_collecting", amountCents: 12000, currency: "usd", periodStart: start.toISOString(), periodEnd: start.toISOString(), issuedAt: "x", dueAt: null, paidAt: null }];
    await openTab("Subscription");
    fireEvent.change(screen.getByLabelText("Stub invoice amount (USD)"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByText("Generated. The answer was lost on the way back, but the invoice is in the list.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Generate again anyway" })).toBeNull();
  });
});
