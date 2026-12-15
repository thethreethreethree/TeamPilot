// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Audit 2026-12-15: the customer index filtered only the 500 customers it was sent, said "No customers yet." when a
 * search matched nobody, never said the list stopped at 500, and promised clickable cards that went nowhere.
 */
vi.mock("@/components/learning/LearningHint", () => ({
  LearningHint: ({ children, whatItIs, how }: { children?: React.ReactNode; whatItIs?: string; how?: string }) => (
    <div data-hint={`${whatItIs ?? ""} ${how ?? ""}`}>{children}</div>
  ),
}));
import CareCustomersPage from "../page";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const customer = (id: string, name: string) => ({ id, name, email: `${id}@example.com`, phone: null, lifetimeValue: null, signupDate: null, lastSeenAt: null, conversationCount: 2 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("C.A.R.E customer index", () => {
  it("searches on the server and says when nobody matches", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(String(u));
      return String(u).includes("q=") ? ok({ customers: [], capped: false }) : ok({ customers: [customer("a", "Ann")], capped: false });
    }));
    render(<CareCustomersPage />);
    expect(await screen.findByText("Ann")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search customers by name or email"), { target: { value: "zed" } });
    expect(await screen.findByText(/No customer matches/)).toBeTruthy();
    expect(screen.queryByText("No customers yet.")).toBeNull();
    expect(urls.some((u) => u.endsWith("/api/care/agent/customers?q=zed"))).toBe(true);
  });
  it("says when the list stopped at the limit", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ customers: [customer("a", "Ann")], capped: true, limit: 500 })));
    render(<CareCustomersPage />);
    expect(await screen.findByText(/Showing the 500 most recently seen customers/)).toBeTruthy();
  });
  it("still says No customers yet when there are none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ customers: [], capped: false })));
    render(<CareCustomersPage />);
    expect(await screen.findByText("No customers yet.")).toBeTruthy();
  });
  it("no longer promises cards that open a history", () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ customers: [] })));
    const { container } = render(<CareCustomersPage />);
    const hint = container.querySelector("[data-hint]")?.getAttribute("data-hint") ?? "";
    expect(hint).not.toMatch(/Click a card|card links into/);
  });
});
