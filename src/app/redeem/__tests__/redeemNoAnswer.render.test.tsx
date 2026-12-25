// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

// A redeem whose answer never arrived (2026-12-24). The company may have been made; the next press was refused as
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

describe("redeem: an answer that never arrived", () => {
  it("finishes and goes to the module when the company was made", async () => {
    await toDetails();
    redeem = () => {
      companyId = "c1";
      throw new TypeError("Failed to fetch");
    };
    press();
    expect(await screen.findByText(/all set/i)).toBeTruthy();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/remote-sales"), { timeout: 12_000 }); // a 1.5s timer; slack for a loaded machine (supervisor round 27)
  });

  it("says the key may have been used, and the next refusal finishes once the company shows", async () => {
    await toDetails();
    redeem = () => {
      throw new TypeError("Failed to fetch");
    };
    press();
    expect(await screen.findByText(/your key may have been used/i)).toBeTruthy();
    // The first press did go through; the profile shows it only now.
    companyId = "c1";
    redeem = () => json(422, { error: "This access code has already been used." });
    press();
    expect(await screen.findByText(/all set/i)).toBeTruthy();
  });

  it("a gateway page with no sentence is treated like no answer", async () => {
    await toDetails();
    redeem = () => new Response("<html>bad gateway</html>", { status: 502 });
    press();
    expect(await screen.findByText(/your key may have been used/i)).toBeTruthy();
  });

  it("a timeout with a JSON body and no sentence is treated like no answer (the shared rule)", async () => {
    await toDetails();
    redeem = () => new Response("{}", { status: 408, headers: { "content-type": "application/json" } });
    press();
    expect(await screen.findByText(/your key may have been used/i)).toBeTruthy();
  });

  it("someone who already had a company is never told it is done", async () => {
    companyId = "existing";
    await toDetails();
    redeem = () => {
      throw new TypeError("Failed to fetch");
    };
    press();
    expect(await screen.findByText(/your key may have been used/i)).toBeTruthy();
    redeem = () => json(422, { error: "You already belong to a company." });
    press();
    expect(await screen.findByText("You already belong to a company.")).toBeTruthy();
    expect(screen.queryByText(/all set/i)).toBeNull();
  });

  it("a refusal with no lost answer before it shows the route's sentence", async () => {
    await toDetails();
    redeem = () => json(422, { error: "This access code has already been used." });
    companyId = null;
    press();
    expect(await screen.findByText("This access code has already been used.")).toBeTruthy();
  });

  it("a profile that cannot be read never reads as done", async () => {
    profileReadFails = true;
    await toDetails();
    redeem = () => {
      throw new TypeError("Failed to fetch");
    };
    press();
    expect(await screen.findByText(/your key may have been used/i)).toBeTruthy();
    expect(screen.queryByText(/all set/i)).toBeNull();
  });
});
