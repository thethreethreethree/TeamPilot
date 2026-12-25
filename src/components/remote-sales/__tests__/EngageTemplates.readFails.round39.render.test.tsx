// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { EngageTemplates } from "../EngageTemplates";

/**
 * Cross-exam round 39, survivor 9: a new snippet saved with no answer whose library re-read failed must say the list
 * could not be read again, never "Check the list below", which a failed read cannot show.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("a failed re-read says the list could not be read again, and Save waits", async () => {
  let posts = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).includes("/booking-link")) return new Response(JSON.stringify({ url: null }));
    if (init?.method === "POST") { posts += 1; throw new TypeError("Failed to fetch"); }
    if (posts > 0) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ templates: [] }));
  }));
  render(<EngageTemplates isManager={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "New snippet" }));
  fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Sign-off" } });
  fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Thanks, talk soon" } });
  const save = () => screen.getAllByRole("button", { name: /^Save$|Saving/ }).at(-1) as HTMLButtonElement;
  fireEvent.click(save());
  expect(await screen.findByText("The server did not answer, so this snippet may have been saved, and the list could not be read again. Change it to save it again.")).toBeTruthy();
  expect(screen.queryByText(/Check the list below/)).toBeNull();
  expect(save().disabled).toBe(true);
});
