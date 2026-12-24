// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Assign (review 2026-12-17): a failed team read left the roster empty, and an empty roster hides the Assign button,
 * so assigning vanished with no reason. It now says the team couldn't load.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { BulkActionBar } from "../ConversationsApp";

afterEach(() => cleanup());

const bar = (teamFailed: boolean, team: Array<{ id: string; fullName: string; role: string | null; isSupportAgent: boolean }> = []) =>
  render(
    <BulkActionBar count={2} team={team} teamFailed={teamFailed} currentUserId="u1" viewKey={"mine" as never} acting={false}
      onClear={() => {}} onArchive={() => {}} onReopen={() => {}} onAssign={() => {}} onRetryTeam={async () => {}} />,
  );

describe("Bulk bar — Assign when the team didn't load", () => {
  it("says assigning is unavailable instead of hiding it silently", () => {
    bar(true);
    expect(screen.getByText(/Couldn.t load your team, so assigning is unavailable/)).toBeTruthy();
  });
  it("a loaded team shows Assign and no notice", () => {
    bar(false, [{ id: "u2", fullName: "Ana", role: "agent", isSupportAgent: true }]);
    expect(screen.getByRole("button", { name: /Assign/ })).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your team/)).toBeNull();
  });
});
