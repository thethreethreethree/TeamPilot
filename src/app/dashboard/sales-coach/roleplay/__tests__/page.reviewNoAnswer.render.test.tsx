// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * 2026-12-25 sweep: a practice review that got no answer said "Couldn't reach the server ... try again", although the
 * review may have been made and counted. It now says so, and that another press makes a new one. A turn with no
 * answer keeps its own sentence, and a refusal shows the route's.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

const DEAL = "22222222-2222-4222-8222-222222222222";
const RUN = { title: "Practice the next call", persona: "The CFO.", situation: "Comparing options.", focus: "Confirm the date", hasBrief: true, personas: [] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

function serve(review: "drop" | "refuse" | "cut" | "empty", turn: "ok" | "drop" | "cut" = "ok") {
  window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?deal=${DEAL}`);
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).includes("/dry-run")) return new Response(JSON.stringify(RUN));
    if (String(u).includes("/roleplay") && init?.body) {
      const phase = (JSON.parse(String(init.body)) as { phase: string }).phase;
      if (phase === "turn") {
        if (turn === "drop") throw new TypeError("Failed to fetch");
        if (turn === "cut") return new Response('{"reply":"What do', { status: 200 });
        return new Response(JSON.stringify({ reply: "What does it cost?" }));
      }
      if (review === "drop") throw new TypeError("Failed to fetch");
      if (review === "cut") return new Response('{"review":{"summ', { status: 200 });
      if (review === "empty") return new Response(JSON.stringify({ review: {} }), { status: 200 });
      return new Response(JSON.stringify({ error: "This practice was already scored. Start it again for a new attempt.", already: true }), { status: 409 });
    }
    return new Response(JSON.stringify({}));
  }));
}

async function talk() {
  render(<RoleplayPage />);
  await screen.findAllByText(RUN.title);
  fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
  fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("an assigned practice whose review got no answer", () => {
  // Supervisor round 34: pressing again is refused as already scored, so the sentence says where the score shows.
  it("says where its score shows instead of inviting a second review", async () => {
    window.history.replaceState(null, "", "/dashboard/sales-coach/roleplay?assignment=as1");
    const scenario = { title: "Handle the price objection", persona: "A buyer.", situation: "Budget is tight.", focus: "Hold the price", channel: "phone", pass_score: 70 };
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/api/coach/remote/assignments")) return new Response(JSON.stringify({ assignments: [{ id: "as1", scenario }] }));
      if (String(u).includes("/roleplay") && init?.body) {
        const phase = (JSON.parse(String(init.body)) as { phase: string }).phase;
        if (phase === "turn") return new Response(JSON.stringify({ reply: "What does it cost?" }));
        throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RoleplayPage />);
    await screen.findAllByText(scenario.title);
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    expect(await screen.findByText("The server did not answer, so this practice may have been scored. Its score shows with the assignment in Remote Sales, Training: check there before reviewing it again.")).toBeTruthy();
    expect(screen.queryByText(/Review again anyway makes a new one, counted as another practice/)).toBeNull();
  });
});

describe("roleplay review and turn failures", () => {
  it("a review with no answer says it may have been made and that pressing again makes a new one", async () => {
    serve("drop");
    await talk();
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    expect(await screen.findByText("The server did not answer, so the review may have been made. Review again anyway makes a new one, counted as another practice.")).toBeTruthy();
    // Risk sweep after supervisor round 34: a second review is a deliberate press until another line is added.
    expect(screen.getByRole("button", { name: /Review again anyway/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /End & review/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "One more thing" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("button", { name: /End & review/ }, { timeout: 5000 })).toBeTruthy();
  });

  it("a refused review shows the route's sentence", async () => {
    serve("refuse");
    await talk();
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    expect(await screen.findByText("This practice was already scored. Start it again for a new attempt.")).toBeTruthy();
  });

  it("a turn with no answer keeps its own sentence", async () => {
    serve("drop", "drop");
    await talk();
    expect(await screen.findByText(/Couldn.t reach the coach/, undefined, { timeout: 5000 })).toBeTruthy();
  });

  // Cross-exam round 33, D1: a 200 whose body was cut off blanked the page and deleted the practice's saved copy.
  it("a review whose answer was cut off keeps the practice on screen and says it may have been made", async () => {
    serve("cut");
    await talk();
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    expect(await screen.findByText(/review may have been made/)).toBeTruthy();
    // The practice stays, and reviewing it again is a deliberate press (risk sweep after supervisor round 34).
    expect(screen.getByRole("button", { name: /Review again anyway/ })).toBeTruthy();
    expect(screen.getByText("What does it cost?")).toBeTruthy();
    // (A practice from a deal keeps no saved copy, so the copy's survival is the ordering in endReview, not asserted here.)
  });

  // Cross-exam round 34 survivor: only a missing review was tested; a review with no summary is as incomplete.
  it("a 200 whose review has no summary keeps the practice on screen and says it may have been made", async () => {
    serve("empty");
    await talk();
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    expect(await screen.findByText(/review may have been made/)).toBeTruthy();
    expect(screen.getByText("What does it cost?")).toBeTruthy();
  });

  it("a turn whose answer was cut off adds no empty prospect turn and puts the line back", async () => {
    serve("drop", "cut");
    await talk();
    expect(await screen.findByText("The coach's reply was cut off. Send your line again.", undefined, { timeout: 5000 })).toBeTruthy();
    expect((screen.getByLabelText("Your line to the prospect") as HTMLInputElement).value).toBe("Hi there");
  });

  // Cross-exam round 35, D6: the "maybe reviewed" mark outlived a review that worked, so a fresh practice of the same
  // length offered "Review again anyway".
  it("after an unsure review and then one that works, a fresh practice offers End & review", async () => {
    let reviews = 0;
    window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?deal=${DEAL}`);
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/dry-run")) return new Response(JSON.stringify(RUN));
      if (String(u).includes("/roleplay") && init?.body) {
        const phase = (JSON.parse(String(init.body)) as { phase: string }).phase;
        if (phase === "turn") return new Response(JSON.stringify({ reply: "What does it cost?" }));
        reviews += 1;
        if (reviews === 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ review: { summary: "Good call.", whatWorked: [], toImprove: [], correctLine: null } }));
      }
      return new Response(JSON.stringify({}));
    }));
    await talk();
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: /End & review/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Review again anyway/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Practice again/ }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    expect(screen.getByRole("button", { name: /End & review/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Review again anyway/ })).toBeNull();
  });
});
