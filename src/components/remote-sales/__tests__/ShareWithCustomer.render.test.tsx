// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ShareWithCustomer } from "../ShareWithCustomer";

/** Share with the customer (0399): switched off says why and offers nothing; someone not allowed sees nothing. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("ShareWithCustomer", () => {
  it("switched off: the reason, no Make a link", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ enabled: false, offMessage: "Sharing calls with customers is switched off until the recording-notice wording is settled. Nothing has been shared.", links: [] }))));
    render(<ShareWithCustomer sessionId="s1" />);
    expect(await screen.findByText(/switched off until the recording-notice wording is settled/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make a link" })).toBeNull();
  });
  it("not the rep or an admin (404): nothing shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    const { container } = render(<ShareWithCustomer sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});
