// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EloguardDownload } from "../EloguardDownload";

/** The Eloguard button says up front when a company has no build, and a failed download speaks. */
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NO_BUILD = "Eloguard is set up for each company.";

describe("EloguardDownload", () => {
  it("tells a company without a build why, instead of offering a button that fails", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    render(<EloguardDownload version="0.1.0" noBuildText={NO_BUILD} />);
    expect(await screen.findByText(NO_BUILD)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /download eloguard/i })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/eloguard/download", { method: "HEAD" });
  });

  it("enables the button for a company with a build, and shows the route's sentence when the download is refused", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    render(<EloguardDownload version="0.1.0" noBuildText={NO_BUILD} />);
    const button = screen.getByRole("button", { name: /download eloguard/i }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Too many requests just now. Please try again in 30 seconds." }), { status: 429 }));
    fireEvent.click(button);
    expect((await screen.findByRole("alert")).textContent).toMatch(/try again in 30 seconds/);
  });

  it("still offers the download when the check itself can't be reached", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<EloguardDownload version="0.1.0" noBuildText={NO_BUILD} />);
    expect(await screen.findByText(/couldn't check access just now/i)).toBeTruthy();
    expect((screen.getByRole("button", { name: /download eloguard/i }) as HTMLButtonElement).disabled).toBe(false);
  });
});
