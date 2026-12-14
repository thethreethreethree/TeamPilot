// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * "What we've noticed" (review 2026-12-14): a failed history read used to fall through to "We need a few more
 * conversations with this customer", about a customer who may have dozens. It now says the history couldn't load.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { CustomerPanel } from "../ConversationsApp";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const conversation = {
  id: "conv1",
  source: "email",
  customer: { name: "Test Customer", email: "test@example.com", phone: null, signupDate: null, lifetimeValue: null, lastSeenAt: null },
} as never;

const panel = () => render(<CustomerPanel conversation={conversation} events={[]} width={320} onCollapse={() => {}} />);

describe("Customer panel — What we've noticed", () => {
  it("a failed read says the history couldn't load, not that there are too few conversations", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "x" }) })));
    panel();
    expect(await screen.findByText(/Couldn.t load this customer.s history/)).toBeTruthy();
    expect(screen.queryByText(/need a few more conversations/)).toBeNull();
  });
  it("a real below-threshold history still says it needs more conversations", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ totalConversations: 1, resolvedConversations: 0, topConcerns: [], enoughData: false }) })),
    );
    panel();
    expect(await screen.findByText(/need a few more conversations/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this customer/)).toBeNull();
  });
});
