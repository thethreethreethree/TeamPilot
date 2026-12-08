// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Move a deal (0457, R13): admins only; the current rep isn't offered; the move is posted; a failed team read is said. */
const role = vi.hoisted(() => ({ admin: true }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => role.admin }));
import { DealMove, DealMoves } from "../DealMove";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  role.admin = true;
});
const team = () => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ members: [{ id: "a", full_name: "Ana" }, { id: "b", full_name: "Ben" }] }))));

describe("DealMove", () => {
  it("an admin moves the deal to another rep (not the current one) and is told how many to-dos went", async () => {
    team();
    const post = vi.fn(async (_b: Record<string, unknown>, onOk?: (j: Record<string, unknown>) => void) => (onOk?.({ ok: true, todosMoved: 2 }), true));
    render(<DealMove repId="a" busy={false} post={post} />);
    fireEvent.click(screen.getByRole("button", { name: "Move to another rep" }));
    const pick = (await screen.findByLabelText("New rep")) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["Choose a rep…", "Ben"]);
    expect((screen.getByRole("button", { name: "Move deal" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(pick, { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: "Move deal" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith({ action: "move", toRep: "b" }, expect.any(Function)));
    expect(await screen.findByText("Moved to Ben with 2 open to-dos.")).toBeTruthy();
  });
  it("not shown to a rep", () => {
    role.admin = false;
    team();
    render(<DealMove repId="a" busy={false} post={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Move to another rep" })).toBeNull();
  });
  it("a failed team read is said, not an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 500 })));
    render(<DealMove repId="a" busy={false} post={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Move to another rep" }));
    expect(await screen.findByText(/Couldn't read the team/)).toBeTruthy();
    expect(screen.queryByLabelText("New rep")).toBeNull();
  });
});

describe("DealMoves", () => {
  it("says who moved it from whom to whom", () => {
    render(<DealMoves moves={[{ from: "a", to: "b", by: "c", todosMoved: 1, at: "2026-12-08T10:00:00Z" }]} actors={{ a: "Ana", b: "Ben", c: "Cy" }} />);
    expect(screen.getByText(/moved from Ana to Ben by Cy · 1 open to-do went with it/)).toBeTruthy();
  });
  it("nothing when never moved", () => {
    const { container } = render(<DealMoves moves={[]} actors={{}} />);
    expect(container.textContent).toBe("");
  });
});
