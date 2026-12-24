// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: company setup is a new customer's first action. A dropped connection showed "Failed to fetch", a
 * gateway page on join showed a JSON parse error, and a database error on launch showed the database's own words.
 */
const st = vi.hoisted(() => ({
  push: vi.fn(),
  rpc: { data: null, error: null } as { data: unknown; error: unknown },
  zone: null as string | null,
}));
vi.mock("@/lib/datetime/browserTimeZone", () => ({ browserTimeZone: () => st.zone }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: st.push, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => st.rpc,
  }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
import OnboardingPage from "../page";

const fetchMock = vi.fn();
beforeEach(() => {
  st.push.mockReset();
  st.rpc = { data: null, error: null };
  st.zone = null;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function join() {
  render(<OnboardingPage />);
  fireEvent.click(screen.getByText(/Join with an invite code/));
  fireEvent.change(screen.getByPlaceholderText("Invite code"), { target: { value: "ABC123" } });
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  return (await screen.findByRole("alert")).textContent;
}

function fillWizard() {
  render(<OnboardingPage />);
  const go = () => fireEvent.click(screen.getByRole("button", { name: /Continue|Launch ELOSTATE/ }));
  fireEvent.change(screen.getByPlaceholderText("Acme Corp"), { target: { value: "Acme" } });
  go();
  fireEvent.click(screen.getByRole("button", { name: "Technology" }));
  fireEvent.click(screen.getByRole("button", { name: "1-10" }));
  fireEvent.click(screen.getByRole("button", { name: "Growth" }));
  go();
  fireEvent.click(screen.getByRole("button", { name: /Improve team execution/ }));
  go();
  fireEvent.change(screen.getByPlaceholderText("Your name"), { target: { value: "Ana" } });
  go();
  go();
  go();
}

async function launch() {
  fillWizard();
  return (await screen.findByRole("alert")).textContent;
}

describe("Company setup errors read as sentences", () => {
  it("a dropped connection on join says the server could not be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await join()).toBe("Couldn't reach the server. Check your connection and try again.");
  });
  it("a gateway page on join reads as the plain fallback, not a parse error", async () => {
    fetchMock.mockResolvedValue(new Response("<!DOCTYPE html><html>502</html>", { status: 502 }));
    expect(await join()).toBe("Couldn't join with that code.");
  });
  it("the server's own sentence on join is kept", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "That code was sent to a different email." }, { status: 403 }));
    expect(await join()).toBe("That code was sent to a different email.");
  });
  it("a database error on launch reads as the plain fallback", async () => {
    st.rpc = { data: null, error: Object.assign(new Error('duplicate key value violates unique constraint "companies_pkey"'), { code: "23505" }) };
    expect(await launch()).toBe("Could not complete setup. Please try again.");
    expect(st.push).not.toHaveBeenCalled();
  });
  it("the setup function's own sentence on launch is kept", async () => {
    st.rpc = { data: null, error: Object.assign(new Error("Company name is required"), { code: "P0001" }) };
    expect(await launch()).toBe("Company name is required");
  });
});

describe("onboarding after signing up from an invite link (audit 2026-12-15)", () => {
  it("opens on joining that team with the code filled in, and joining clears it", async () => {
    window.localStorage.setItem("elostate.pendingInvite.v1", JSON.stringify({ code: "TEAM42", at: Date.now() }));
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    render(<OnboardingPage />);
    const box = (await screen.findByPlaceholderText("Invite code")) as HTMLInputElement;
    expect(box.value).toBe("TEAM42");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).code).toBe("TEAM42");
    expect(window.localStorage.getItem("elostate.pendingInvite.v1")).toBeNull();
  });

  it("with nothing pending it opens on creating a company, as before", () => {
    window.localStorage.clear();
    render(<OnboardingPage />);
    expect(screen.queryByPlaceholderText("Invite code")).toBeNull();
    expect(screen.getByText(/Join with an invite code/)).toBeTruthy();
  });
});

describe("onboarding after starting an access-key redemption (audit 2026-12-15)", () => {
  it("points back to the access key page instead of only offering a new company", () => {
    window.localStorage.clear();
    window.localStorage.setItem("elostate.pendingRedeem.v1", String(Date.now()));
    render(<OnboardingPage />);
    const link = screen.getByRole("link", { name: "Finish on the access key page" });
    expect(link.getAttribute("href")).toBe("/redeem");
  });
});

describe("a new company takes the owner's time zone (2026-12-24)", () => {
  const patches = () => fetchMock.mock.calls.filter((c) => c[0] === "/api/settings" && c[1]?.method === "PATCH");
  /** /api/settings answers the GET with `current` and the PATCH with `patch`; anything else (invites) is a 200. */
  const serve = (current: string | null, patch: () => Promise<Response> = async () => new Response("{}", { status: 200 })) =>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") return patch();
      if (url === "/api/settings") return current === null ? new Response("{}", { status: 500 }) : Response.json({ company: { timezone: current } });
      return new Response("{}", { status: 200 });
    });

  it("saves the browser zone on a company still on UTC, then opens the dashboard", async () => {
    st.rpc = { data: "c1", error: null };
    st.zone = "America/Chicago";
    serve("UTC");
    fillWizard();
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
    expect(patches()).toHaveLength(1);
    expect(JSON.parse(String(patches()[0]?.[1]?.body))).toEqual({ timezone: "America/Chicago" });
  });

  it("leaves a zone already chosen alone (a wizard finished after setup returns the existing company)", async () => {
    st.rpc = { data: "c1", error: null };
    st.zone = "America/Chicago";
    serve("Asia/Kolkata");
    fillWizard();
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
    expect(patches()).toHaveLength(0);
  });

  it("sends nothing when the browser is on UTC or gives no zone", async () => {
    st.rpc = { data: "c1", error: null };
    for (const zone of ["UTC", null]) {
      st.zone = zone;
      st.push.mockReset();
      fetchMock.mockReset();
      serve("UTC");
      fillWizard();
      await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
      expect(fetchMock.mock.calls.filter((c) => c[0] === "/api/settings")).toHaveLength(0);
      cleanup();
    }
  });

  it("a failed read, a refused save or a dropped save still finishes setup", async () => {
    st.rpc = { data: "c1", error: null };
    st.zone = "Europe/Berlin";
    const cases: Array<[string | null, () => Promise<Response>, number]> = [
      [null, async () => new Response("{}", { status: 200 }), 0],
      ["UTC", async () => new Response("{}", { status: 500 }), 1],
      ["UTC", async () => { throw new TypeError("Failed to fetch"); }, 1],
    ];
    for (const [current, patch, sent] of cases) {
      st.push.mockReset();
      fetchMock.mockReset();
      serve(current, patch);
      fillWizard();
      await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
      expect(patches()).toHaveLength(sent);
      expect(screen.queryByRole("alert")).toBeNull();
      cleanup();
    }
  });

  it("waits for the save before leaving the page, so a slow save is not cut off by the redirect", async () => {
    st.rpc = { data: "c1", error: null };
    st.zone = "America/Chicago";
    let finishSave: (r: Response) => void = () => {};
    serve("UTC", () => new Promise<Response>((resolve) => { finishSave = resolve; }));
    fillWizard();
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(st.push).not.toHaveBeenCalled();
    finishSave(new Response("{}", { status: 200 }));
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
  });

  it("gives each request a time limit", async () => {
    st.rpc = { data: "c1", error: null };
    st.zone = "America/Chicago";
    serve("UTC");
    fillWizard();
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    const settingsCalls = fetchMock.mock.calls.filter((c) => c[0] === "/api/settings");
    expect(settingsCalls).toHaveLength(2);
    for (const c of settingsCalls) expect(c[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("a failed setup sends no time zone", async () => {
    st.rpc = { data: null, error: Object.assign(new Error("Company name is required"), { code: "P0001" }) };
    st.zone = "America/Chicago";
    serve("UTC");
    expect(await launch()).toBe("Company name is required");
    expect(fetchMock.mock.calls.filter((c) => c[0] === "/api/settings")).toHaveLength(0);
  });
});

describe("the last step says which time zone launch will set (2026-12-24)", () => {
  const toLastStep = () => {
    render(<OnboardingPage />);
    const go = () => fireEvent.click(screen.getByRole("button", { name: /Continue|Launch ELOSTATE/ }));
    fireEvent.change(screen.getByPlaceholderText("Acme Corp"), { target: { value: "Acme" } });
    go();
    fireEvent.click(screen.getByRole("button", { name: "Technology" }));
    fireEvent.click(screen.getByRole("button", { name: "1-10" }));
    fireEvent.click(screen.getByRole("button", { name: "Growth" }));
    go();
    fireEvent.click(screen.getByRole("button", { name: /Improve team execution/ }));
    go();
    fireEvent.change(screen.getByPlaceholderText("Your name"), { target: { value: "Ana" } });
    go();
    go();
  };

  it("names the browser zone and points to Settings", () => {
    st.zone = "America/Chicago";
    toLastStep();
    expect(screen.getByText(/time zone to/).textContent).toMatch(/America\/Chicago from this browser, unless it already has one\. You can change it in Settings\./);
  });

  it("says nothing when the browser is on UTC or gives no zone", () => {
    for (const zone of ["UTC", null]) {
      st.zone = zone;
      toLastStep();
      expect(screen.getByRole("button", { name: /Launch ELOSTATE/ })).toBeTruthy(); // on step 6, where the line would be
      expect(screen.queryByText(/time zone to/)).toBeNull();
      cleanup();
    }
  });
});

describe("team invites from the wizard (2026-12-24)", () => {
  function launchWithInvites(emails: string[]) {
    render(<OnboardingPage />);
    const go = () => fireEvent.click(screen.getByRole("button", { name: /Continue|Launch ELOSTATE/ }));
    fireEvent.change(screen.getByPlaceholderText("Acme Corp"), { target: { value: "Acme" } });
    go();
    fireEvent.click(screen.getByRole("button", { name: "Technology" }));
    fireEvent.click(screen.getByRole("button", { name: "1-10" }));
    fireEvent.click(screen.getByRole("button", { name: "Growth" }));
    go();
    fireEvent.click(screen.getByRole("button", { name: /Improve team execution/ }));
    go();
    fireEvent.change(screen.getByPlaceholderText("Your name"), { target: { value: "Ana" } });
    go();
    go();
    for (const email of emails) {
      fireEvent.click(screen.getByRole("button", { name: /Add a teammate|Add another/ }));
      const boxes = screen.getAllByPlaceholderText("teammate@company.com");
      fireEvent.change(boxes[boxes.length - 1]!, { target: { value: email } });
    }
    go();
  }
  const answers = (byEmail: Record<string, number>) =>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/team") {
        const { email } = JSON.parse(String(init?.body)) as { email: string };
        return new Response("{}", { status: byEmail[email] ?? 200 });
      }
      return new Response("{}", { status: 200 });
    });

  it("an invite that already exists (409) is not reported as failed", async () => {
    st.rpc = { data: "c1", error: null };
    answers({ "bo@acme.com": 409, "cy@acme.com": 409 });
    launchWithInvites(["bo@acme.com", "cy@acme.com"]);
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
  });

  it("a refusal that is not a 409 (400, 403) is still listed", async () => {
    st.rpc = { data: "c1", error: null };
    answers({ "bo@acme.com": 400, "cy@acme.com": 403 });
    launchWithInvites(["bo@acme.com", "cy@acme.com"]);
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard/team?inviteFailed=bo%40acme.com%2Ccy%40acme.com"));
  });

  it("the same email entered twice is sent once", async () => {
    st.rpc = { data: "c1", error: null };
    answers({});
    launchWithInvites(["bo@acme.com", "BO@acme.com "]);
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard"));
    expect(fetchMock.mock.calls.filter((c) => c[0] === "/api/team")).toHaveLength(1);
  });

  it("an invite that really failed is still listed on the team page", async () => {
    st.rpc = { data: "c1", error: null };
    answers({ "bo@acme.com": 409, "cy@acme.com": 500 });
    launchWithInvites(["bo@acme.com", "cy@acme.com"]);
    await vi.waitFor(() => expect(st.push).toHaveBeenCalledWith("/dashboard/team?inviteFailed=cy%40acme.com"));
  });
});
