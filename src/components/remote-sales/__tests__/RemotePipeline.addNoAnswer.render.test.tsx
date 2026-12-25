// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Adding a prospect whose answer is lost (2026-12-24): the deal may exist, so the form says so, keeps what was typed and
 * reads the list again, where a refusal with a sentence still says that sentence.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const NO_ANSWER = /The server did not answer, so the prospect may have been added/;
const list = () => new Response(JSON.stringify({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));

type Answer = "throw" | "gateway" | "timeout" | "cutoff" | "sentence500" | "refused" | "bare4xx";
function stub(answer: Answer) {
  const seen = { posts: 0, listReads: 0 };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") {
        seen.posts += 1;
        if (answer === "throw") throw new TypeError("Failed to fetch");
        if (answer === "gateway") return new Response("<html>Bad gateway</html>", { status: 504 });
        if (answer === "timeout") return new Response("", { status: 408 });
        if (answer === "cutoff") return new Response('{"id":"ne', { status: 200 });
        if (answer === "sentence500") return new Response(JSON.stringify({ error: "Couldn't add the prospect right now." }), { status: 500 });
        if (answer === "bare4xx") return new Response("<html>Too many requests</html>", { status: 429 });
        return new Response(JSON.stringify({ error: "Name is required." }), { status: 400 });
      }
      if (url.startsWith("/api/coach/remote/prospects")) {
        seen.listReads += 1;
        return list();
      }
      return new Response(JSON.stringify({}));
    })
  );
  return seen;
}

async function addAcme() {
  render(<RemotePipeline />);
  fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
  fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
  fireEvent.change(screen.getByPlaceholderText(/Deal amount, e.g./), { target: { value: "1500" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("adding a prospect when the answer is lost", () => {
  // "timeout": this screen's copy of the rule left out 408; it now uses the shared answerMayHaveLanded.
  it.each(["throw", "gateway", "timeout", "cutoff"] as const)("%s: says it may have been added, keeps the form, and reads the list again", async (answer) => {
    const seen = stub(answer);
    await addAcme();
    await waitFor(() => expect(seen.listReads).toBeGreaterThan(0));
    const before = seen.listReads;
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    expect((await screen.findByText(NO_ANSWER)).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(seen.listReads).toBe(before + 1));
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Acme");
    expect((screen.getByPlaceholderText(/Deal amount, e.g./) as HTMLInputElement).value).toBe("1500");
    expect(seen.posts).toBe(1);
  });

  it.each([
    ["sentence500", /Couldn't add the prospect right now\./],
    ["refused", /Name is required\./],
    ["bare4xx", /Couldn't add the prospect\./],
  ] as const)("%s: says the route's sentence, not that it may have been added", async (answer, sentence) => {
    const seen = stub(answer);
    await addAcme();
    await waitFor(() => expect(seen.listReads).toBeGreaterThan(0));
    const before = seen.listReads;
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(screen.queryByText(NO_ANSWER)).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.listReads).toBe(before);
  });
});
