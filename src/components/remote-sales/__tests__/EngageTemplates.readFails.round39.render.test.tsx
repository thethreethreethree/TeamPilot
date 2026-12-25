// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { EngageTemplates } from "../EngageTemplates";

/**
 * Cross-exam round 39, survivor 9: a new snippet saved with no answer whose library re-read failed must say the list
 * could not be read again, never "Check the list below", which a failed read cannot show.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FAILED = /^The server did not answer, so this snippet may have been saved, and the list could not be read again\. Press Try again to read it; Save waits until then, so it is not saved twice\./;
function serve(reads: Array<"fail" | unknown[]>) {
  const st = { posts: 0, n: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).includes("/booking-link")) return new Response(JSON.stringify({ url: null }));
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    const r = reads[Math.min(st.n++, reads.length - 1)]!;
    if (r === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ templates: r }));
  }));
  return st;
}
const save = () => screen.getAllByRole("button", { name: /^Save$|^Save again anyway$|Saving/ }).at(-1) as HTMLButtonElement;
async function draft() {
  render(<EngageTemplates isManager={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "New snippet" }));
  fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Sign-off" } });
  fireEvent.change(screen.getByLabelText("Template text"), { target: { value: "Thanks, talk soon" } });
  fireEvent.click(save());
}
const tryAgain = () => within(screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" });

it("a failed re-read says the list could not be read again, and Save waits behind a Try again that only reads", async () => {
  const st = serve([[], "fail"]);
  await draft();
  const line = await screen.findByText(FAILED);
  expect(line.closest("[role=alert]")).toBeTruthy();
  expect(screen.queryByText(/Check the list below/)).toBeNull();
  expect(save().disabled).toBe(true);
  expect(save().textContent).toBe("Save");
  fireEvent.click(tryAgain());
  await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
  expect(st.posts).toBe(1);
  expect(save().disabled).toBe(true);
});

it("Try again that reads the list without it offers Save again anyway", async () => {
  const st = serve([[], "fail", []]);
  await draft();
  await screen.findByText(FAILED);
  fireEvent.click(tryAgain());
  expect(await screen.findByText(/does not show this snippet, so it was probably not saved/)).toBeTruthy();
  expect(save().textContent).toBe("Save again anyway");
  expect(save().disabled).toBe(false);
  expect(st.posts).toBe(1);
});

it("Try again that finds a new one with this name and text closes the editor and says it was saved", async () => {
  const made = { id: "t9", kind: "snippet", name: "Sign-off", subject: null, body: "Thanks, talk soon", isCompany: false, mine: true, updatedAt: "x" };
  serve([[], "fail", [made]]);
  await draft();
  await screen.findByText(FAILED);
  fireEvent.click(tryAgain());
  expect(await screen.findByText("Saved. The answer was lost on the way back, but the snippet is in the list.")).toBeTruthy();
  expect(screen.queryByLabelText("Template text")).toBeNull();
});
