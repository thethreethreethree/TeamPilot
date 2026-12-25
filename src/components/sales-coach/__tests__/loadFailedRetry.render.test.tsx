// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MyProgress } from "../MyProgress";
import { CoachingPlans } from "../CoachingPlans";
import { TwoFactorPanel } from "../../settings/TwoFactorPanel";
import { NotificationMutesPanel } from "../../settings/NotificationMutesPanel";

/**
 * Sales Coach and settings panels whose read failed offer Try again, and Try again reads again (2026-12-24 sweep:
 * these lines said Refresh or Reload to try again, which lost everything else open on the page). Two read in an
 * effect re-run by an attempt counter, two through a load function.
 */
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function failOnce(ok: unknown) {
  let calls = 0;
  const f = vi.fn(() => (++calls === 1 ? res({}, 500) : res(ok)));
  vi.stubGlobal("fetch", f);
  return f;
}

async function retry(failure: RegExp, f: ReturnType<typeof vi.fn>) {
  await screen.findByText(failure);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(screen.queryByText(failure)).toBeNull());
}

describe("Try again on a failed Sales Coach or settings panel", () => {
  it("my progress reads again (effect)", async () => {
    const f = failOnce({ sessions: 0 });
    render(<MyProgress />);
    await retry(/Couldn't load your progress/, f);
  });

  it("notification settings read again and list the notices (effect)", async () => {
    const f = failOnce({ muted: [] });
    render(<NotificationMutesPanel />);
    await retry(/Couldn't load your notification settings/, f);
    await vi.waitFor(() => expect(document.querySelector("ul")).toBeTruthy());
  });

  it("a rep's coaching plan reads again (load function)", async () => {
    const f = failOnce({ available: true, plans: [] });
    render(<CoachingPlans manager={false} />);
    await retry(/Couldn't load coaching plans/, f);
    await vi.waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  });

  it("sign-in methods read again (load function)", async () => {
    const f = failOnce({ factors: [] });
    render(<TwoFactorPanel />);
    await retry(/Couldn't load your sign-in methods/, f);
  });
});
