// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ThemeProvider, isEmbeddedWidgetPath } from "../ThemeProvider";

/** Supervisor round 39, broken 1: on a customer's site the widget iframe asks for "light dark", so the widget page must
 *  follow the device too. A stored or signed-in theme made the two differ, and the browser painted an opaque box
 *  behind the bubble and the open panel for dark-mode visitors. */

function device(light: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("light") ? light : !light,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.colorScheme = "";
  window.history.pushState({}, "", "/");
});

describe("Embedded widget theme follows the device", () => {
  it("names the widget paths only", () => {
    expect(isEmbeddedWidgetPath("/widget/care/abc")).toBe(true);
    expect(isEmbeddedWidgetPath("/widget")).toBe(true);
    expect(isEmbeddedWidgetPath("/widgets")).toBe(false);
    expect(isEmbeddedWidgetPath("/dashboard")).toBe(false);
  });

  it("on /widget: ignores a stored theme and never asks for the signed-in theme", async () => {
    window.history.pushState({}, "", "/widget/care/tok");
    window.localStorage.setItem("execos.theme.v1", "dark");
    device(true);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ preference: "dark" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ThemeProvider><p>w</p></ThemeProvider>);
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("light"));
    expect(document.documentElement.style.colorScheme).toBe("light");
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("elsewhere: a stored theme still wins and a device with no choice asks for the signed-in theme", async () => {
    window.history.pushState({}, "", "/dashboard");
    device(true);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ preference: "dark" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<ThemeProvider><p>d</p></ThemeProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/me/theme"));
    await waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("dark"));
  });
});

describe("The pre-paint script in the root layout", () => {
  const src = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
  const script = /const NO_FLASH_THEME_SCRIPT = `([\s\S]*?)`/.exec(src)?.[1] ?? "";
  const run = () => new Function(script)();

  it("is found", () => expect(script).toContain("execos.theme.v1"));

  it("on /widget: follows the device even with a stored theme", () => {
    window.history.pushState({}, "", "/widget/care/tok");
    window.localStorage.setItem("execos.theme.v1", "dark");
    device(true);
    run();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("elsewhere: a stored theme wins", () => {
    window.history.pushState({}, "", "/dashboard");
    window.localStorage.setItem("execos.theme.v1", "dark");
    device(true);
    run();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });
});

describe("The embed loader", () => {
  it("asks for a scheme that follows the device, so a transparent iframe stays see-through", () => {
    const loader = readFileSync(join(process.cwd(), "public/care-widget.js"), "utf8");
    expect(loader).toContain('"color-scheme: light dark"');
    expect(loader).not.toContain('"color-scheme: normal"');
  });
});
