// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { ApiKeysPanel } from "../ApiKeysPanel";

/**
 * Supervisor round 38: the MCP address read window.location.origin during render, so the server's HTML ("/api/mcp") and
 * the browser's first render ("https://…/api/mcp") differed, a hydration mismatch. The server's render and the hydrating
 * render now both say "/api/mcp", and the origin is filled in after.
 */
afterEach(() => vi.unstubAllGlobals());

describe("ApiKeysPanel: the MCP address (round 38)", () => {
  it("the server's HTML has no origin, and hydrating it raises no mismatch and then shows the origin", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [] }))));
    const html = renderToString(<ApiKeysPanel />);
    expect(html).toContain("<code>/api/mcp</code>");
    expect(html).not.toContain(window.location.origin);
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(container, <ApiKeysPanel />, { onRecoverableError: (e) => errors.push(e) });
      });
      expect(errors.filter((e) => /hydrat/i.test(String(Array.isArray(e) ? e.join(" ") : e)))).toEqual([]);
      expect(container.textContent).toContain(`${window.location.origin}/api/mcp`);
    } finally {
      spy.mockRestore();
      act(() => root?.unmount());
      container.remove();
    }
  });
});
