// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * C-ENAB-43 (0596): collateral in the Engage library. A manager keeps a deck or one-pager as a name, an https link and a
 * line on when to send it; an email step in Today adds it to the email as "name: link", carried by the mail link. A
 * refused save is said in words and keeps what was typed.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";
import { EngageTemplates } from "../EngageTemplates";

const past = new Date(Date.now() - 3_600_000).toISOString();
const item = {
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme renewal", contactName: "Dana Smith", contactTitle: "VP",
  contactEmail: "dana@example.com", contactPhone: "+1 555 010 0123", state: "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Following up, Dana", text: "Hi Dana,\nthanks" },
  dueAt: past, overdue: true,
};
const DECK = { id: "c1", kind: "collateral", name: "Pricing one-pager", subject: null, body: "Send after a pricing question", linkUrl: "https://files.example.com/pricing.pdf", isCompany: true, mine: false, updatedAt: "x" };
function serve(templates: unknown[], post?: () => Response) {
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return post ? post() : new Response(JSON.stringify({ ok: true, id: "new" }));
    }
    if (String(url).includes("/templates")) return new Response(JSON.stringify({ templates }));
    return new Response(JSON.stringify(String(url).includes("/enrolments") ? { items: [item], outcomes: [], viewerId: "me" } : { flows: [] }));
  }));
  return posts;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // Cross-exam round 60: a step card keeps its draft in this tab, so one test's draft must not reach the next.
  window.sessionStorage.clear();
});

describe("Engage Today: add collateral to an email", () => {
  it("adds name and link to the end of the email, and the mail link carries it (a rep's own collateral: its plain link)", async () => {
    const posts = serve([{ ...DECK, isCompany: false, mine: true }]);
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Add collateral"), { target: { value: "c1" } });
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hi Dana,\nthanks\n\nPricing one-pager: https://files.example.com/pricing.pdf");
    expect(screen.getByText("Open in email").closest("a")!.getAttribute("href")).toContain(encodeURIComponent("Pricing one-pager: https://files.example.com/pricing.pdf"));
    expect(screen.getByRole("status").textContent).toBe("Added as its own link: opens are counted only for the company's collateral.");
    expect(posts).toEqual([]);
  });
  it("C-DEAL-69: the company's collateral goes in as the deal's tracked link, made for this step's deal", async () => {
    const posts = serve([DECK], () => new Response(JSON.stringify({ url: "https://elostate.com/l/AbCdEfGhIjKlMnOpQrStUvWxYz012-_9", name: "Pricing one-pager" })));
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Add collateral"), { target: { value: "c1" } });
    await waitFor(() => expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hi Dana,\nthanks\n\nPricing one-pager: https://elostate.com/l/AbCdEfGhIjKlMnOpQrStUvWxYz012-_9"));
    expect(posts).toEqual([{ templateId: "c1", key: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
    expect((fetch as unknown as { mock: { calls: Array<[string, RequestInit?]> } }).mock.calls.some(([u, i]) => i?.method === "POST" && u === "/api/coach/remote/prospects/d1/collateral-links")).toBe(true);
  });
  it("no collateral (or one without a safe link): no picker", async () => {
    serve([{ ...DECK, linkUrl: "javascript:alert(1)" }]);
    render(<RemoteEngage />);
    expect(await screen.findByText("Following up, Dana")).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText("Add collateral")).toBeNull());
  });
});

describe("Engage Templates: collateral", () => {
  it("a manager makes company collateral: a link, no merge fields, Save waits for the link; it is listed with its link", async () => {
    const posts = serve([DECK]);
    render(<EngageTemplates isManager />);
    const link = (await screen.findByText("https://files.example.com/pricing.pdf")).closest("a")!;
    expect(link.getAttribute("href")).toBe("https://files.example.com/pricing.pdf");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("region", { name: "Collateral" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New collateral" }));
    expect(screen.queryByRole("group", { name: "Insert a field" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Product deck" } });
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "For a first meeting" } });
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Collateral link"), { target: { value: "https://files.example.com/deck.pdf" } });
    fireEvent.click(screen.getByLabelText(/Share with the whole company/));
    fireEvent.click(save);
    await waitFor(() => expect(posts[0]).toEqual({ action: "save", kind: "collateral", name: "Product deck", linkUrl: "https://files.example.com/deck.pdf", body: "For a first meeting", isCompany: true }));
  });
  // Cross-exam round 43, mutant 125: Edit opened with the link blank, so Save stayed off until the link was typed again.
  it("Edit on collateral shows its saved link, and Save sends it without retyping", async () => {
    const posts = serve([{ ...DECK, mine: true }]);
    render(<EngageTemplates isManager />);
    await screen.findByText("https://files.example.com/pricing.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect((screen.getByLabelText("Collateral link") as HTMLInputElement).value).toBe("https://files.example.com/pricing.pdf");
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(posts[0]).toMatchObject({ action: "save", id: "c1", kind: "collateral", linkUrl: "https://files.example.com/pricing.pdf" }));
  });
  // Cross-exam round 43, mutant 127: the held save is keyed on every field, the link included, so a new collateral whose
  // read failed is released by correcting only its link.
  it("a held new collateral is released by correcting only its link", async () => {
    let reads = 0;
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
      if (String(url).includes("/templates")) {
        reads += 1;
        return reads > 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ templates: [] }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<EngageTemplates isManager />);
    fireEvent.click(await screen.findByRole("button", { name: "New collateral" }));
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Deck" } });
    fireEvent.change(screen.getByLabelText("Collateral link"), { target: { value: "https://files.example.com/deck.pdf" } });
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "First meeting" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/the list could not be read again/);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Collateral link"), { target: { value: "https://files.example.com/deck-v2.pdf" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/the list could not be read again/)).toBeNull();
    expect(posts).toBe(1);
  });
  it("a refused save says why and keeps what was typed", async () => {
    serve([], () => new Response(JSON.stringify({ error: "Collateral needs a link that starts with https://, with no spaces." }), { status: 400 }));
    render(<EngageTemplates isManager />);
    fireEvent.click(await screen.findByRole("button", { name: "New collateral" }));
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Deck" } });
    fireEvent.change(screen.getByLabelText("Collateral link"), { target: { value: "http://files.example.com/deck.pdf" } });
    fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "First meeting" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const said = await screen.findByText(/Collateral needs a link that starts with https/);
    expect(said.getAttribute("role")).toBe("alert");
    expect((screen.getByLabelText("Collateral link") as HTMLInputElement).value).toBe("http://files.example.com/deck.pdf");
  });
});
