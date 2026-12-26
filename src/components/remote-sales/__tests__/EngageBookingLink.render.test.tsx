// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { EngageBookingLink } from "../EngageBookingLink";

/** 0489 (C-ENG-52): the rep sets, changes or removes their link; a refusal and a failed read are shown. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EngageBookingLink", () => {
  it("saves a link, then removes it", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        const b = JSON.parse(init.body!);
        posts.push(b);
        return json({ url: b.url ? b.url.trim() : null });
      }
      return json({ url: null });
    }));
    render(<EngageBookingLink />);
    fireEvent.change(await screen.findByLabelText("Booking link"), { target: { value: "https://calendly.com/rae" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/now fills with it/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText(/shows as a gap/)).toBeTruthy();
    expect(posts).toEqual([{ url: "https://calendly.com/rae" }, { url: null }]);
  });
  it("a refusal is shown in words", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => (init?.method === "POST" ? json({ error: "Use the full https:// link to your booking page, with no spaces." }, 400) : json({ url: null }))));
    render(<EngageBookingLink />);
    fireEvent.change(await screen.findByLabelText("Booking link"), { target: { value: "calendly.com/rae" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/full https:\/\/ link/)).toBeTruthy();
  });
  it("a failed read says so", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({}, 500)));
    render(<EngageBookingLink />);
    expect(await screen.findByText(/Couldn't read your booking link/)).toBeTruthy();
  });
});

describe("EngageBookingLink — no answer (sweep 2026-12-26)", () => {
  for (const [what, post] of [
    ["the request never answered", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a gateway page with no sentence", () => json({}, 504)],
  ] as const) {
    it(`${what}: says the link may have been saved, saving again is safe, and the link typed stays`, async () => {
      vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => (init?.method === "POST" ? post() : json({ url: null }))));
      render(<EngageBookingLink />);
      fireEvent.change(await screen.findByLabelText("Booking link"), { target: { value: "https://calendly.com/rae" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect((await screen.findByRole("status")).textContent).toBe(
        "The server did not answer, so your booking link may or may not have been saved. Saving it again is safe.",
      );
      expect((screen.getByLabelText("Booking link") as HTMLInputElement).value).toBe("https://calendly.com/rae");
    });
  }
});
