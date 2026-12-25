// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// Cross-exam round 27; setup copied from redeemNoAnswer.render.test.tsx.
// "already been used" and the new owner was left on the redeem page with a company that existed.

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(""),
}));

let companyId: string | null = null;
let profileReadFails = false;
const auth = {
  getUser: vi.fn(async () => ({ data: { user: { id: "u1" } } })),
  signUp: vi.fn(),
};
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth,
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            profileReadFails ? { data: null, error: { message: "x" } } : { data: { company_id: companyId }, error: null },
        }),
      }),
    }),
  }),
}));

import RedeemPage from "../page";

type Handler = (url: string) => Promise<Response> | Response;
let redeem: Handler;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.useRealTimers();
  push.mockReset();
  companyId = null;
  profileReadFails = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/pilot/validate") return json(200, { valid: true, module: "remote_sales" });
      if (url === "/api/me/landing") return json(200, { landing: "/dashboard/remote-sales" });
      return redeem(url);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function toDetails() {
  render(<RedeemPage />);
  fireEvent.change(await screen.findByLabelText("Access key"), { target: { value: "ABCD234" } });
  fireEvent.submit(screen.getByLabelText("Access key").closest("form")!);
  fireEvent.change(await screen.findByLabelText("Company name"), { target: { value: "Acme" } });
}
const press = () => fireEvent.submit(screen.getByLabelText("Company name").closest("form")!);


/**
 * Cross-exam round 27. Before the press, the page reads whether the signed-in person already has a company; a read that
 * fails must count as "had one", so a lost answer is never turned into "all set" for someone the server refused ("already
 * belongs to a company"). Treating an unreadable company as none survived the batch's own tests.
 */
describe("redeem: the company read before the press fails", () => {
  it("a lost answer says the key may have been used and never says all set, even when a later read shows a company", async () => {
    await toDetails();
    profileReadFails = true; // the read before the press fails
    redeem = () => {
      // The person already had company "old"; the server refused (or never ran). The read after works and shows "old".
      profileReadFails = false;
      companyId = "old";
      throw new TypeError("Failed to fetch");
    };
    press();
    expect(await screen.findByText(/your key may have been used/i)).toBeTruthy();
    expect(screen.queryByText(/all set/i)).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});
