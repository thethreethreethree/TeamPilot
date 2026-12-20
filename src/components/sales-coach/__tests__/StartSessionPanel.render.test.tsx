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

/** Founder 2026-12-20: a call the rubric does not cover (an intro) is coached on what was said, not scored. */
describe("StartSessionPanel — the rubric switch", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async (url: string) =>
      url === "/api/coach/sales-session"
        ? new Response(JSON.stringify({ session: { id: "s1" } }), { status: 200 })
        : new Response("{}", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const startBody = () => {
    const call = fetchMock.mock.calls.find((c) => c[0] === "/api/coach/sales-session");
    return JSON.parse(String((call![1] as RequestInit).body)) as Record<string, unknown>;
  };
  const nameAndStart = () => {
    fireEvent.change(screen.getByPlaceholderText(/Client \/ campaign/i), { target: { value: "Acme intro" } });
    fireEvent.click(screen.getByRole("button", { name: /Start Coaching/ }));
  };

  it("an ordinary call is started as before, with no rubric field", async () => {
    render(<StartSessionPanel module="remote_sales" />);
    const toggle = screen.getByRole("button", { name: /Not a rubric call/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    nameAndStart();
    await vi.waitFor(() => expect(fetchMock.mock.calls.some((c) => c[0] === "/api/coach/sales-session")).toBe(true));
    expect(startBody()).not.toHaveProperty("rubric");
  });

  it("pressed, it says what changes and starts the call without the rubric", async () => {
    render(<StartSessionPanel module="remote_sales" />);
    fireEvent.click(screen.getByRole("button", { name: /Not a rubric call/ }));
    const toggle = screen.getByRole("button", { name: /Coaching without rubric/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toMatch(/won.t be scored against the rubric.*what you did well and what to work on/s);
    nameAndStart();
    await vi.waitFor(() => expect(fetchMock.mock.calls.some((c) => c[0] === "/api/coach/sales-session")).toBe(true));
    expect(startBody()).toMatchObject({ rubric: false, clientLabel: "Acme intro" });
  });
});

