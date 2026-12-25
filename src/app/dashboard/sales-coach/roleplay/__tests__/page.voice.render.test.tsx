// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/**
 * Voice practice on the role-play page (0538, D9): offered only when the company's minutes allow it; with voice on, the
 * prospect's reply is spoken; minutes used up mid-practice turn voice off and say why, and the typed turn still lands.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const speakBodies: string[] = [];
const stub = (voiceState: string, speak: () => Response) => {
  const calls: string[] = [];
  speakBodies.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    calls.push(String(u));
    if (String(u).includes("/settings/voice-practice")) return new Response(JSON.stringify({ state: voiceState }));
    if (String(u).includes("/voice/speak")) {
      speakBodies.push(String(init?.body));
      return speak();
    }
    if (String(u).includes("/roleplay") && init?.body) return new Response(JSON.stringify({ reply: "Not now." }));
    return new Response(JSON.stringify({}));
  }));
  return calls;
};

describe("roleplay voice", () => {
  it("no voice button when the company's voice practice is off", async () => {
    const calls = stub("off", () => new Response(""));
    render(<RoleplayPage />);
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    await waitFor(() => expect(calls.some((c) => c.includes("/settings/voice-practice"))).toBe(true));
    expect(screen.queryByRole("button", { name: /Voice/ })).toBeNull();
  });

  it("with minutes left, voice on speaks the reply; used up mid-practice turns voice off and says why", async () => {
    const calls = stub("ok", () => new Response(JSON.stringify({ error: "This month's voice practice minutes are used up." }), { status: 429 }));
    render(<RoleplayPage />);
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    const voice = await screen.findByRole("button", { name: /Voice/ });
    fireEvent.click(voice);
    expect(screen.getByRole("button", { name: "Speak your line" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Not now.")).toBeTruthy(); // the typed turn lands whatever voice does
    expect(await screen.findByText(/minutes are used up/)).toBeTruthy();
    expect(calls.some((c) => c.includes("/voice/speak"))).toBe(true);
    expect(screen.queryByRole("button", { name: /Voice/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Speak your line" })).toBeNull();
  });

  // C-ENAB-15/21: the prospect's voice.
  it("no voice choice when voice practice is off", async () => {
    const calls = stub("off", () => new Response(""));
    render(<RoleplayPage />);
    await waitFor(() => expect(calls.some((c) => c.includes("/settings/voice-practice"))).toBe(true));
    expect(screen.queryByLabelText("Prospect's voice")).toBeNull();
  });

  it("left alone, the company voice is asked for exactly as before (no voiceId sent)", async () => {
    stub("ok", () => new Response(new Uint8Array(4)));
    vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } pause() {} onended: unknown = null; });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    render(<RoleplayPage />);
    expect((await screen.findByLabelText("Prospect's voice") as HTMLSelectElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Voice/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(speakBodies.length).toBe(1));
    expect(JSON.parse(speakBodies[0]!)).toEqual({ text: "Not now." });
  });

  it("a chosen voice is sent with each spoken reply, shown on the practice and kept with the persona for recovery", async () => {
    stub("ok", () => new Response(new Uint8Array(4)));
    vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } pause() {} onended: unknown = null; });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    render(<RoleplayPage />);
    fireEvent.change(await screen.findByLabelText("Prospect's voice"), { target: { value: "21m00Tcm4TlvDq8ikWAM" } });
    fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
    expect(await screen.findByText(/Voice: Rachel/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /^Voice$/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(speakBodies.length).toBe(1));
    expect(JSON.parse(speakBodies[0]!)).toEqual({ text: "Not now.", voiceId: "21m00Tcm4TlvDq8ikWAM" });
    expect(JSON.parse(sessionStorage.getItem("sc-roleplay-inprogress")!)).toMatchObject({ voice: "21m00Tcm4TlvDq8ikWAM" });
  });

  // Cross-exam round 43, mutants 84/85/89: a reload mid-practice keeps the chosen curated voice, and only a curated one.
  const resume = (voice: string) =>
    sessionStorage.setItem(
      "sc-roleplay-inprogress",
      JSON.stringify({ context: "phone", persona: "A busy owner", voice, custom: "", difficulty: "standard", messages: [{ role: "prospect", text: "Who is this?" }] }),
    );
  const speakOnce = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /^Voice$/ }));
    fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(speakBodies.length).toBe(1));
    return JSON.parse(speakBodies[0]!) as Record<string, unknown>;
  };
  it("a reload mid-practice keeps the chosen voice: it is shown and every spoken reply asks for it", async () => {
    resume("21m00Tcm4TlvDq8ikWAM");
    stub("ok", () => new Response(new Uint8Array(4)));
    vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } pause() {} onended: unknown = null; });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    render(<RoleplayPage />);
    expect(await screen.findByText("Who is this?")).toBeTruthy();
    expect(await screen.findByText(/Voice: Rachel/)).toBeTruthy();
    expect(await speakOnce()).toEqual({ text: "Not now.", voiceId: "21m00Tcm4TlvDq8ikWAM" });
  });

  it("a stored voice that is not one of the curated voices is not taken back: the company voice is used", async () => {
    resume("not-a-curated-voice");
    stub("ok", () => new Response(new Uint8Array(4)));
    vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } pause() {} onended: unknown = null; });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    render(<RoleplayPage />);
    expect(await screen.findByText("Who is this?")).toBeTruthy();
    expect(await speakOnce()).toEqual({ text: "Not now." });
    expect(screen.queryByText(/Voice:/)).toBeNull();
  });

  it("a kept voice is not named on the practice when the company's voice practice is off", async () => {
    resume("21m00Tcm4TlvDq8ikWAM");
    const calls = stub("off", () => new Response(""));
    render(<RoleplayPage />);
    expect(await screen.findByText("Who is this?")).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.includes("/settings/voice-practice"))).toBe(true));
    expect(screen.queryByText(/Voice:/)).toBeNull();
  });

  it("C-ENAB-21: a deal's practice offers the same voice choice and voices the deal's person in it", async () => {
    window.history.replaceState(null, "", "/dashboard/sales-coach/roleplay?deal=22222222-2222-4222-8222-222222222222");
    try {
      vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } pause() {} onended: unknown = null; });
      vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
      speakBodies.length = 0;
      const turns: Array<Record<string, unknown>> = [];
      vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
        if (String(u).includes("/settings/voice-practice")) return new Response(JSON.stringify({ state: "ok" }));
        if (String(u).includes("/dry-run")) return new Response(JSON.stringify({ title: "Practice the next call", persona: "On the call: the decision maker (CFO).", situation: "Comparing options.", focus: "Confirm the date", hasBrief: false, personas: [] }));
        if (String(u).includes("/voice/speak")) return (speakBodies.push(String(init?.body)), new Response(new Uint8Array(4)));
        if (String(u).includes("/roleplay") && init?.body) return (turns.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ reply: "Not now." })));
        return new Response(JSON.stringify({}));
      }));
      render(<RoleplayPage />);
      expect(await screen.findByText("Set by the deal, above.")).toBeTruthy();
      fireEvent.change(await screen.findByLabelText("Prospect's voice"), { target: { value: "pNInz6obpgDQGcFmaJgB" } });
      fireEvent.click(screen.getByRole("button", { name: /Start roleplay/ }));
      fireEvent.click(await screen.findByRole("button", { name: /^Voice$/ }));
      fireEvent.change(screen.getByLabelText("Your line to the prospect"), { target: { value: "Hi there" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await waitFor(() => expect(speakBodies.length).toBe(1));
      expect(turns[0]).toMatchObject({ persona: "On the call: the decision maker (CFO).", dealRun: true });
      expect(JSON.parse(speakBodies[0]!)).toEqual({ text: "Not now.", voiceId: "pNInz6obpgDQGcFmaJgB" });
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });
});
