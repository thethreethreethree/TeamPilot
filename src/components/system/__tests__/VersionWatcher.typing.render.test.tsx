// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * A new version never reloads the page over something typed and not sent (founder 2026-12-24: "revise all similar
 * faulty structure"). The reload used to look only for a live recording, so a half-written reply was thrown away the
 * moment a deploy landed and the person came back to the tab.
 */
const reload = vi.fn();
let VersionWatcher: typeof import("../VersionWatcher").VersionWatcher;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BUILD_COMMIT", "old");
  ({ VersionWatcher } = await import("../VersionWatcher"));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ build: { commit: "new" } }), { status: 200 })));
  Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
  window.sessionStorage.clear();
  reload.mockClear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const visibility = (state: "hidden" | "visible") => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

function Page() {
  return (
    <>
      <textarea aria-label="Reply" defaultValue="" />
      <input type="text" placeholder="Search conversations" defaultValue="" />
      <input type="search" aria-label="Find" defaultValue="" />
      <div data-unsent="ignore"><input type="text" aria-label="Note to self" defaultValue="" /></div>
      <VersionWatcher />
    </>
  );
}

describe("VersionWatcher keeps what is typed", () => {
  it("a revisit with a reply typed holds the update and says so; once the reply is gone the update applies", async () => {
    render(<Page />);
    await settle();
    expect(await screen.findByText("A new version of the app is available.")).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "Half a reply" } });
    visibility("hidden");
    visibility("visible");
    await settle(1700);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("A new version of the app is ready. Something on this page may not be sent or saved yet, so it waits for that. Press Reload when you are ready.")).toBeTruthy();
    // Sent and cleared: the next safe checkpoint applies the update.
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "" } });
    act(() => { window.dispatchEvent(new Event("elostate:safe-to-update")); });
    await settle(1700);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("words left in a search box, or a box that opts out, do not hold the update (cross-exam round 18)", async () => {
    render(<Page />);
    await settle();
    await screen.findByText("A new version of the app is available.");
    fireEvent.input(screen.getByPlaceholderText("Search conversations"), { target: { value: "refund" } });
    fireEvent.input(screen.getByLabelText("Find"), { target: { value: "acme" } });
    fireEvent.input(screen.getByLabelText("Note to self"), { target: { value: "x" } });
    visibility("hidden");
    visibility("visible");
    await settle(1700);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("with nothing typed, a revisit still applies the update", async () => {
    render(<Page />);
    await settle();
    visibility("hidden");
    visibility("visible");
    await settle(1700);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("typing during the short beat before the reload stops it", async () => {
    render(<Page />);
    await settle();
    visibility("hidden");
    visibility("visible");
    await settle(200);
    expect(screen.getByText("Updating to the latest version…")).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "x" } });
    await settle(1600);
    expect(reload).not.toHaveBeenCalled();
  });

  it("the Reload button asks first when something typed would be lost", async () => {
    render(<Page />);
    await settle();
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "Half a reply" } });
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    await settle();
    expect(screen.getByText("Something here may not be sent or saved")).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});
