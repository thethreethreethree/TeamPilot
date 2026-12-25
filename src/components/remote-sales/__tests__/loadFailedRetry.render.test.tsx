// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { DealPlaybook } from "../DealPlaybook";
import { WarningLimitsEditor } from "../WarningLimitsEditor";
import { EngageBookingLink } from "../EngageBookingLink";
import { RemoteCallsList } from "../RemoteCallsList";

/**
 * A panel whose read failed offers Try again, and Try again reads again (2026-12-24 sweep: these lines were a dead
 * end until the whole page was reloaded). One panel with a load function, two whose read lives in an effect.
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

describe("Try again on a failed panel", () => {
  it("deal playbook reads again", async () => {
    const f = failOnce({ available: true, type: null, items: [] });
    render(<DealPlaybook dealId="d1" />);
    await screen.findByText(/Couldn't load this deal's playbook/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn't load this deal's playbook/)).toBeNull());
  });

  it("warning limits read again and show the form", async () => {
    const f = failOnce({ limits: { quietDays: 10, ghostedDays: 10, minContacts: 10, fewContactsAfterDays: 10, closeWindowDays: 10 } });
    render(<WarningLimitsEditor onSaved={() => {}} />);
    await screen.findByText(/Couldn't load the warning limits/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn't load the warning limits/)).toBeNull());
    expect(document.body.textContent).not.toContain("undefined");
  });

  it("booking link reads again and shows the saved link", async () => {
    const f = failOnce({ url: "https://cal.example/me" });
    render(<EngageBookingLink />);
    await screen.findByText(/Couldn't read your booking link/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(await screen.findByDisplayValue("https://cal.example/me")).toBeTruthy();
  });

  it("the calls list reads again and shows the calls", async () => {
    const f = failOnce({ sessions: [], isManager: false });
    render(<RemoteCallsList />);
    await screen.findByText(/Couldn't load your calls/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn't load your calls/)).toBeNull());
    await vi.waitFor(() => expect(screen.queryByText(/Loading calls/)).toBeNull());
  });
});
