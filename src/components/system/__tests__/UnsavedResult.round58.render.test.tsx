// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useState } from "react";
import { UnsavedResult } from "../UnsavedResult";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

// Supervisor round 58: a paid AI answer shown and saved nowhere holds the automatic update reload like typed words.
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

describe("UnsavedResult", () => {
  it("counts as unsent only while shown", () => {
    const { rerender } = render(<UnsavedResult shown={false} />);
    expect(hasUnsentTyping()).toBe(false);
    rerender(<UnsavedResult shown />);
    expect(hasUnsentTyping()).toBe(true);
    rerender(<UnsavedResult shown={false} />);
    expect(hasUnsentTyping()).toBe(false);
  });

  it("a shown paid answer holds the update on a revisit and says so; once it is put away the update applies", async () => {
    function Page() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <UnsavedResult shown={shown} />
          <button type="button" onClick={() => setShown(false)}>Put away</button>
          <VersionWatcher />
        </>
      );
    }
    render(<Page />);
    await settle();
    expect(await screen.findByText("A new version of the app is available.")).toBeTruthy();
    visibility("hidden");
    visibility("visible");
    await settle(1700);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(/Something on this page may not be sent or saved yet, so it waits for that/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put away" }));
    act(() => { window.dispatchEvent(new Event("elostate:safe-to-update")); });
    await settle(1700);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("every screen that shows a paid answer it never saves marks it while shown", () => {
    const marks: Record<string, string> = {
      PlaybookDraft: "!!draft && !kept",
      HiddenDetractors: "!!res",
      AskAccounts: "thread.length > 0 || !!earlier",
      MarketView: "(!!card?.text && !card.error) || Object.keys(ready).length > 0",
      PersonaResearch: "!!research",
      TopicGroups: "!!drafts && drafts.length > 0",
      AskRecord: "turns.length > 0",
      RemotePipeline: "thread.length > 0",
    };
    for (const [f, cond] of Object.entries(marks)) {
      const src = readFileSync(`src/components/remote-sales/${f}.tsx`, "utf8");
      expect(src, f).toContain(`<UnsavedResult shown={${cond}} />`);
    }
  });
});
