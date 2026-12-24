// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AddAgentDialog } from "../AddAgentDialog";

/**
 * The team-password read in Add agent: a failure said "close and open this again", which cleared what the admin had
 * typed. Try again now reads the passwords alone and keeps the form (2026-12-24 sweep).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const pw = [{ id: "p1", title: "Spring team", secret: "s", created_at: "2026-12-01T00:00:00Z" }];

function openNew() {
  render(<AddAgentDialog open onClose={() => {}} onAdded={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "New user" }));
}

describe("Add agent: the team passwords read", () => {
  it("Try again loads the passwords and keeps the typed email and name", async () => {
    let ok = false;
    const f = vi.fn(async () => (ok ? new Response(JSON.stringify({ passwords: pw })) : new Response("{}", { status: 500 })));
    vi.stubGlobal("fetch", f);
    openNew();
    expect(await screen.findByText("Couldn't load the team passwords.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dana@co.com" } });
    fireEvent.change(screen.getByLabelText("Jane Ramirez"), { target: { value: "Dana" } });
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const sel = (await screen.findByLabelText("Team password")) as HTMLSelectElement;
    expect(sel.value).toBe("p1");
    expect(screen.queryByText(/Couldn't load the team passwords/)).toBeNull();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("dana@co.com");
    expect((screen.getByLabelText("Jane Ramirez") as HTMLInputElement).value).toBe("Dana");
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("a retry that fails again, or answers a body it cannot read, says it still did not load", async () => {
    let n = 0;
    const f = vi.fn(async () => (n++ === 0 ? new Response("{}", { status: 500 }) : new Response("not json", { status: 200 })));
    vi.stubGlobal("fetch", f);
    openNew();
    await screen.findByText("Couldn't load the team passwords.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(screen.queryByLabelText("Team password")).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("a first read whose body cannot be read says so, never an endless Loading", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not json", { status: 200 })));
    openNew();
    expect(await screen.findByText("Couldn't load the team passwords.")).toBeTruthy();
    expect(screen.queryByText("Loading…")).toBeNull();
  });
});
