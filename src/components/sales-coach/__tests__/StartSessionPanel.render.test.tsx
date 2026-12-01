// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

import { StartSessionPanel } from "../StartSessionPanel";

/**
 * Pre-Zoom audit 2026-12-01: on video the mic hears only the rep. The hint before the start must say how the
 * prospect's side is captured — including that a call in the Zoom or Teams desktop app has no tab to share (callAudio.ts
 * names that limit once live; the rep should know it before the call starts).
 */
describe("StartSessionPanel (Remote Sales)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("on video, says the mic hears the rep only and that a call in the Zoom or Teams app must be joined from the browser", () => {
    const { container } = render(<StartSessionPanel module="remote_sales" />);
    const text = container.textContent ?? "";
    expect(text).toMatch(/your mic hears\s*your\s*side/i);
    expect(text).toMatch(/Zoom or Teams app has no tab to share: join it from the\s+browser instead/);
    expect(text).toMatch(/upload the call.s recording afterwards/);
    expect(text).toMatch(/Wear headphones: through speakers your mic hears\s+the prospect too/); // pre-Zoom review: echo
  });

  it("the same hint on a phone call", () => {
    const { container } = render(<StartSessionPanel module="remote_sales" />);
    fireEvent.click(screen.getByRole("button", { name: /phone/i }));
    expect(container.textContent).toMatch(/On a phone call, your mic hears/);
  });

  it("the phone/video start reads Start Coaching (team feedback 2026-12-01, V1)", () => {
    render(<StartSessionPanel module="remote_sales" />);
    expect(screen.getByRole("button", { name: /Start Coaching/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Start session$/ })).toBeNull();
  });
});
