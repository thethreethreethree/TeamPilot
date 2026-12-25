// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";

/** Batch I (2026-12-24): a topic save with no answer said "Couldn't save the topic", which invites a second copy. */
vi.mock("@/components/learning/LearningHint", () => ({
  LearningHint: ({ children }: { children: React.ReactNode }) => children,
}));
Element.prototype.scrollIntoView = vi.fn();
import DissectPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const dissect = {
  hasSignal: true, summary: "Two people disagree about a deploy.", problem: { statement: "The deploy keeps slipping", whyItMatters: "Customers wait." },
  evidence: [], rootCause: "No owner.", outsideView: "Nobody decides.", anglesToConsider: [], guidingQuestion: "Who owns it?",
};

describe("Dissect topic save with no answer", () => {
  it("says the topic may have been saved and reads the saved list again", async () => {
    let listReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/dissect/analyze") return new Response(JSON.stringify({ dissect }), { status: 200 });
      if (url === "/api/dissect/topics" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url === "/api/dissect/topics") { listReads += 1; return new Response(JSON.stringify({ topics: [] }), { status: 200 }); }
      return new Response("{}", { status: 404 });
    }));
    render(<DissectPage />);
    await screen.findByText(/Nothing saved yet/);
    fireEvent.change(screen.getByLabelText("The conversation to dissect"), { target: { value: "A: we should ship the deploy today. B: not yet, nobody has signed off on it." } });
    fireEvent.click(screen.getByRole("button", { name: /^Dissect$/ }));
    await screen.findByLabelText("Name this topic");
    const before = listReads;
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    await waitFor(() => expect(listReads).toBe(before + 1));
    expect(screen.queryByText(/Couldn.t save the topic/)).toBeNull();
  });
});
