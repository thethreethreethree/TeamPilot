// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { LlmConnectionPanel as Panel } from "../LlmConnectionPanel";

/** Settings → LLM connection. Pinned 2026-11-23: a failed health read is said — not every provider shown as unconfigured. */
const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("LLM connection panel", () => {
  it("shows configured providers from the health read", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ capabilities: { providers: { deepseek: true, anthropic: false }, activeProvider: "deepseek" } }) });
    render(<Panel />);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/couldn.t read which providers are configured/i)).toBeNull();
  });

  it("a failed health read says so, instead of implying no key is set", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<Panel />);
    expect(await screen.findByText(/couldn.t read which providers are configured/i)).toBeTruthy();
  });

  it("Try again re-reads the providers and the notice goes once the read lands", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ capabilities: { providers: { deepseek: true, anthropic: false }, activeProvider: "deepseek" } }) });
    render(<Panel />);
    expect(await screen.findByText(/couldn.t read which providers are configured/i)).toBeTruthy();
    expect(screen.queryByText(/refresh to check again/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(screen.queryByText(/couldn.t read which providers are configured/i)).toBeNull());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/health");
  });

  it("a retry that fails again keeps the notice and says it still did not load", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<Panel />);
    await screen.findByText(/couldn.t read which providers are configured/i);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(/still did not load/i)).toBeTruthy();
    expect(screen.getByText(/couldn.t read which providers are configured/i)).toBeTruthy();
  });

  it("a health answer with no provider read-out is treated as a failed read, not as no keys", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: "ok" }) });
    render(<Panel />);
    expect(await screen.findByText(/couldn.t read which providers are configured/i)).toBeTruthy();
  });
});
