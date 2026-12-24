// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Three "Couldn't load" lines that sent the person away to retry (close and open it, try again later) now carry
 * Try again, which reads once more in place (2026-12-24 sweep).
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "me" }));
import { DealMove } from "../DealMove";
import { PromptLibrary } from "../PromptLibrary";
import { ShareWithColleague } from "../ShareWithColleague";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe("DealMove: the team read", () => {
  it("Try again reads the team once more and offers the reps", async () => {
    let ok = false;
    const f = vi.fn(async () => (ok ? json({ members: [{ id: "a", full_name: "Ana" }, { id: "b", full_name: "Ben" }] }) : json({}, 500)));
    vi.stubGlobal("fetch", f);
    render(<DealMove repId="a" busy={false} post={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Move to another rep" }));
    expect(await screen.findByText("Couldn't read the team, so there's no one to pick.")).toBeTruthy();
    expect(screen.queryByText(/Try again later/)).toBeNull();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const pick = (await screen.findByLabelText("New rep")) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["Choose a rep…", "Ben"]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("a retry that fails again says so again", async () => {
    const f = vi.fn(async () => json({}, 500));
    vi.stubGlobal("fetch", f);
    render(<DealMove repId="a" busy={false} post={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Move to another rep" }));
    await screen.findByText(/Couldn't read the team/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Couldn't read the team/)).toBeTruthy();
    expect(screen.queryByLabelText("New rep")).toBeNull();
  });
});

describe("PromptLibrary: your company's prompts", () => {
  it("Try again reads once more without closing the library", async () => {
    let ok = false;
    const f = vi.fn(async () => (ok ? json({ agents: [{ id: "a1", name: "Risks raised", instruction: "List every risk." }] }) : json({}, 500)));
    vi.stubGlobal("fetch", f);
    render(<PromptLibrary scope="call" onPick={() => {}} />);
    fireEvent.click(screen.getByText("Prompt library"));
    expect(await screen.findByText("Couldn't load your company's prompts.")).toBeTruthy();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Risks raised")).toBeTruthy();
    expect(screen.getByText("Coach me")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("ShareWithColleague: the teammates read", () => {
  it("Try again reads the team once more without closing the panel, keeping the note", async () => {
    let teamOk = false;
    const f = vi.fn(async (u: string) => {
      if (u === "/api/team") return teamOk ? json({ members: [{ id: "me", full_name: "Me" }, { id: "t1", full_name: "Tia" }] }) : json({}, 500);
      return json({ shares: [] });
    });
    vi.stubGlobal("fetch", f);
    render(<ShareWithColleague sessionId="s1" repId="rep" />);
    fireEvent.click(await screen.findByRole("button", { name: "Share this call" }));
    expect(await screen.findByText("Couldn't load your teammates.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "Listen at 4:10" } });
    teamOk = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("option", { name: "Tia" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByLabelText("Note (optional)") as HTMLTextAreaElement).value).toBe("Listen at 4:10");
    expect(f.mock.calls.filter((c) => c[0] === "/api/team")).toHaveLength(2);
  });
});
