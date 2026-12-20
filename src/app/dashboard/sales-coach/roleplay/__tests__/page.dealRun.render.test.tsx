// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/** C-ENAB-21: a deal's dry run lets the rep pick who to rehearse with; the chosen persona is what the roleplay plays. */
const DEAL = "22222222-2222-4222-8222-222222222222";
const RUN = {
  title: "Practice the next call (Proposal)",
  persona: "On the call: the decision maker (CFO); a champion for the deal (Ops lead).",
  situation: "Where it stands: comparing options.",
  focus: "Confirm the install date",
  hasBrief: true,
  personas: [
    { label: "Everyone on the call", persona: "On the call: the decision maker (CFO); a champion for the deal (Ops lead)." },
    { label: "The decision maker (CFO)", persona: "On the call: the decision maker (CFO), alone." },
    { label: "A champion for the deal (Ops lead)", persona: "On the call: a champion for the deal (Ops lead), alone." },
  ],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("deal dry run persona", () => {
  it("the rep picks the decision maker, and the roleplay is asked to play them", async () => {
    window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?deal=${DEAL}`);
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/dry-run")) return new Response(JSON.stringify(RUN));
      if (String(u).includes("/roleplay") && init?.body) {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ reply: "What does it cost?" }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RoleplayPage />);
    const pick = (await screen.findByLabelText("Rehearse with")) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(RUN.personas.map((p) => p.label));
    // The generic persona cards would replace the deal's person, so they aren't offered on a deal practice.
    expect(screen.queryByRole("button", { name: /Skeptical/ })).toBeNull();
    expect(screen.getByText("Set by the deal, above.")).toBeTruthy();
    fireEvent.change(pick, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(bodies[0]).toMatchObject({ persona: "On the call: the decision maker (CFO), alone.", dealRun: true }), { timeout: 5000 });
  });

  it("a deal practice is not kept for recovery, so it can't come back as a plain practice", async () => {
    window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?deal=${DEAL}`);
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).includes("/dry-run")) return new Response(JSON.stringify(RUN));
      if (String(u).includes("/roleplay") && init?.body) return new Response(JSON.stringify({ reply: "What does it cost?" }));
      return new Response(JSON.stringify({}));
    }));
    render(<RoleplayPage />);
    await screen.findByLabelText("Rehearse with");
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("What does it cost?", undefined, { timeout: 5000 });
    expect(sessionStorage.getItem("sc-roleplay-inprogress")).toBeNull();
  });

  it("offers no choice when the deal has fewer than two people", async () => {
    window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?deal=${DEAL}`);
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/dry-run") ? { ...RUN, personas: [] } : {}))));
    render(<RoleplayPage />);
    await screen.findAllByText(RUN.title);
    expect(screen.queryByLabelText("Rehearse with")).toBeNull();
  });
});
