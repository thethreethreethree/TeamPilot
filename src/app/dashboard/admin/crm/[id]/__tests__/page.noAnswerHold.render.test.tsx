// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";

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
const state = { reads: 0, notes: [] as unknown[], contacts: [] as unknown[], invoices: [] as unknown[], afterFirst: {} as Record<string, unknown[]>, failAfterFirst: false };
type Answer = "drop" | { status: number; body: unknown } | (() => Promise<Response>);
let write: Answer = "drop";
const posts: string[] = [];

beforeEach(() => {
  state.reads = 0;
  state.notes = [];
  state.contacts = [];
  state.invoices = [];
  state.afterFirst = {};
  state.failAfterFirst = false;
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
    if (state.failAfterFirst && state.reads > 1) return new Response("{}", { status: 500 });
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

  // Sweep 2026-12-25: a read that worked and does not show the note offers Add note again anyway with the same words.
  it("not in the notes read again: Add note again anyway sends the same note; a change frees the plain Add note", async () => {
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price." } });
    fireEvent.click(add());
    expect((await screen.findByText("The server did not answer, and this note is not in the notes read again, so it was probably not saved. Press Add note again anyway to add it.")).getAttribute("role")).toBe("status");
    expect(state.reads).toBe(2);
    expect(box().value).toBe("CTO is skeptical about price.");
    expect(screen.queryByRole("button", { name: "Add note" })).toBeNull();
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price; CEO is keen." } });
    expect(add().disabled).toBe(false);
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price." } });
    write = { status: 200, body: { ok: true } };
    fireEvent.click(screen.getByRole("button", { name: "Add note again anyway" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    await waitFor(() => expect(box().value).toBe(""));
  });

  it("the notes could not be read again: Add note waits behind Try again, which only reads", async () => {
    state.failAfterFirst = true;
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price." } });
    fireEvent.click(add());
    const line = await screen.findByText(/this note may have been saved, and the notes could not be read again\. Add note waits/);
    expect(line.closest("[role=alert]")).toBeTruthy();
    expect(add().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add note again anyway" })).toBeNull();
    state.failAfterFirst = false;
    fireEvent.click(within(line.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Add note again anyway" })).toBeTruthy();
    expect(posts).toHaveLength(1);
    expect(box().value).toBe("CTO is skeptical about price.");
  });

  it("the pin is part of the note held: unticking it frees the plain Add note", async () => {
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "Pin me." } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Pin to top" }));
    fireEvent.click(add());
    await screen.findByRole("button", { name: "Add note again anyway" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Pin to top" }));
    expect(add().disabled).toBe(false);
  });

  it("a re-read that shows the note means it was saved: the box clears", async () => {
    state.afterFirst.notes = [{ id: "n1", accountId: "acc1", authorUserId: null, body: "CTO is skeptical about price.", pinned: false, createdAt: "2026-12-25T10:00:00Z", updatedAt: "2026-12-25T10:00:00Z" }];
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "CTO is skeptical about price." } });
    fireEvent.click(add());
    expect(await screen.findByText("Saved. The answer was lost on the way back, but the note is in the list.")).toBeTruthy();
    expect(box().value).toBe("");
    expect(screen.queryByText(/probably not saved/)).toBeNull();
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

  it("a note found by the read after no answer also unticks Pin to top", async () => {
    state.afterFirst.notes = [{ id: "n1", accountId: "acc1", authorUserId: null, body: "Pin me.", pinned: true, createdAt: "2026-12-25T10:00:00Z", updatedAt: "2026-12-25T10:00:00Z" }];
    await openTab("Notes");
    fireEvent.change(box(), { target: { value: "Pin me." } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Pin to top" }));
    fireEvent.click(add());
    expect(await screen.findByText("Saved. The answer was lost on the way back, but the note is in the list.")).toBeTruthy();
    expect(box().value).toBe("");
    expect((screen.getByRole("checkbox", { name: "Pin to top" }) as HTMLInputElement).checked).toBe(false);
  });
});

describe("CRM contacts with no answer", () => {
  async function addDana() {
    await openTab("Contacts");
    fireEvent.click(screen.getByRole("button", { name: /Add contact/ }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Dana Reyes" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
  }

  // Round 37 (BROKEN 2): once the account read again does not show the contact, Add turns into a deliberate
  // "Add again anyway"; a change to the details still frees the plain Add.
  it("not in the list read again: Add again anyway sends it; a change frees the plain Add", async () => {
    await addDana();
    expect(await screen.findByText("The server did not answer, and this contact is not in the list read again, so it was probably not added. Press Add again anyway to add it.")).toBeTruthy();
    expect(state.reads).toBe(2);
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "CTO" } });
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "" } });
    write = { status: 200, body: { ok: true } };
    fireEvent.click(screen.getByRole("button", { name: "Add again anyway" }));
    await waitFor(() => expect(posts.length).toBe(2));
    await waitFor(() => expect(screen.queryByLabelText("Full name")).toBeNull());
  });

  it("while the account is read again, Add waits", async () => {
    let finish: (r: Response) => void = () => {};
    const real = globalThis.fetch;
    await openTab("Contacts");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts.push(String(url)); throw new TypeError("Failed to fetch"); }
      return new Promise<Response>((r) => (finish = r));
    }));
    fireEvent.click(screen.getByRole("button", { name: /Add contact/ }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Dana Reyes" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText(/may have been added\. Reading the contacts again/)).toBeTruthy();
    const btn = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(posts.length).toBe(1);
    vi.stubGlobal("fetch", real);
    await act(async () => finish(new Response(JSON.stringify({ account: ACCOUNT, subscription: null, subscriptions: [], contacts: [], notes: [], invoices: [], activity: [] }))));
    expect(await screen.findByRole("button", { name: "Add again anyway" })).toBeTruthy();
  });

  // The Try again on the held line, not the page's own read-failed line.
  const heldTry = () => within(screen.getByText(/Add waits, because pressing it again/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" });
  // Cross-exam round 39, D6: a failed read used to offer Add again anyway. Now Add waits and Try again reads in place.
  it("a read that fails keeps Add waiting, and Try again reads in place", async () => {
    state.failAfterFirst = true;
    await addDana();
    expect(await screen.findByText(/the contacts could not be read again\. Add waits, because pressing it again would add the contact twice if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
    state.failAfterFirst = false;
    fireEvent.click(heldTry());
    expect(await screen.findByText(/so it was probably not added\. Press Add again anyway/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(posts.length).toBe(1);
  });

  it("Try again whose read shows the contact says it was added (cross-exam round 39, D6)", async () => {
    state.failAfterFirst = true;
    await addDana();
    await screen.findByText(/Add waits, because pressing it again/);
    state.failAfterFirst = false;
    state.afterFirst.contacts = [{ id: "c1", accountId: "acc1", fullName: "Dana Reyes", email: null, role: null, isPrimary: false, isDecisionMaker: false, notes: null, lastContactedAt: null, createdAt: "x", updatedAt: "x" }];
    fireEvent.click(heldTry());
    expect(await screen.findByText("Added. The answer was lost on the way back, but the contact is in the list.")).toBeTruthy();
  });

  // Only a new row counts: a Dana Reyes already on the account is not this add landing.
  it("a contact with the same name already there is not taken as added", async () => {
    const dana = { id: "c0", accountId: "acc1", fullName: "Dana Reyes", email: null, role: null, isPrimary: false, isDecisionMaker: false, notes: null, lastContactedAt: null, createdAt: "x", updatedAt: "x" };
    state.contacts = [dana];
    await addDana();
    expect(await screen.findByText(/so it was probably not added/)).toBeTruthy();
    expect(screen.queryByText(/Added\. The answer was lost/)).toBeNull();
  });

  it("a success keeps details typed while it saved", async () => {
    let answer: (r: Response) => void = () => {};
    write = () => new Promise<Response>((r) => (answer = r));
    await addDana();
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "CTO" } });
    answer(new Response(JSON.stringify({ ok: true })));
    await waitFor(() => expect(state.reads).toBe(2));
    expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("Dana Reyes");
    expect((screen.getByLabelText("Role") as HTMLInputElement).value).toBe("CTO");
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

  it("a success keeps an amount typed while it was made", async () => {
    let answer: (r: Response) => void = () => {};
    write = () => new Promise<Response>((r) => (answer = r));
    await openTab("Subscription");
    const amount = () => screen.getByLabelText("Stub invoice amount (USD)") as HTMLInputElement;
    fireEvent.change(amount(), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    fireEvent.change(amount(), { target: { value: "150" } });
    answer(new Response(JSON.stringify({ ok: true })));
    await waitFor(() => expect(state.reads).toBe(2));
    expect(amount().value).toBe("150");
  });

  it("two presses in the same tick make one invoice", async () => {
    write = () => new Promise<Response>(() => {});
    await openTab("Subscription");
    fireEvent.change(screen.getByLabelText("Stub invoice amount (USD)"), { target: { value: "120" } });
    const b = screen.getByRole("button", { name: "Generate" });
    act(() => {
      b.click();
      b.click();
    });
    await waitFor(() => expect(posts.length).toBe(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(posts.length).toBe(1);
  });
});
