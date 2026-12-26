// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import SupportRequestsPage from "../page";

/** EloState support's inbox (C-COM-14, 2026-12-26): the list, one request opened in full, and an answer added. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ROW = { id: "r1", sent_at: "2026-12-26T02:00:00Z", company_name: "Acme", sender_name: "Dana", kind: "bug", title: "Export is blank", page_path: "/x", status: null, status_at: null, replies: 1 };
const detail = (events: unknown[]) => ({ request: { id: "r1", sentAt: "2026-12-26T02:00:00Z" }, feedback: { body: "Blank PDF on export", page_path: "/dashboard/schedule", payload: { screenshot_data_url: "data:image/png;base64,AAAA" }, created_at: "2026-12-26T01:00:00Z" }, events });

describe("Support requests inbox", () => {
  it("lists requests with company, sender, status and how many are waiting", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ requests: [ROW, { ...ROW, id: "r2", title: "Login loops", status: "fixed", replies: 0 }] }))));
    render(<SupportRequestsPage />);
    expect(await screen.findByText("Export is blank")).toBeTruthy();
    expect(screen.getByText("1 waiting for an answer · 2 in total")).toBeTruthy();
    expect(screen.getByText(/Acme · Dana · bug · sent .* Not answered · 1 reply from them/)).toBeTruthy();
    expect(screen.getByText(/· Fixed$/)).toBeTruthy();
  });
  it("every listed request waiting at the 500 limit says at least, as the sidebar count does; one answered among them does not (cross-exam round 52)", async () => {
    const rows: Array<Omit<typeof ROW, "status"> & { status: string | null }> = Array.from({ length: 500 }, (_, i) => ({ ...ROW, id: `r${i}`, title: `Request ${i}` }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ requests: rows, capped: true }))));
    render(<SupportRequestsPage />);
    expect(await screen.findByText("At least 500 waiting for an answer · 500 shown, those waiting first")).toBeTruthy();
    cleanup();
    rows[499] = { ...rows[499]!, status: "fixed" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ requests: rows, capped: true }))));
    render(<SupportRequestsPage />);
    expect(await screen.findByText("499 waiting for an answer · 500 shown, those waiting first")).toBeTruthy();
  });
  it("a failed list read says so with a Try again that reads again", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", f);
    render(<SupportRequestsPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t load the support requests/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
  });
  it("opening a request shows the report, screenshot and thread; a status answer posts and reloads both", async () => {
    let answered = false;
    const f = vi.fn(async (u: string, i?: RequestInit) => {
      if (u === "/api/admin/support") return new Response(JSON.stringify({ requests: [answered ? { ...ROW, status: "looking_into_it" } : ROW] }));
      if (i?.method === "POST") {
        answered = true;
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }
      return new Response(JSON.stringify(detail(answered ? [{ status: "looking_into_it", note: "Reproduced it.", bySupport: true, at: "2026-12-26T03:00:00Z" }] : [{ status: null, note: "Happens on Safari", bySupport: false, at: "2026-12-26T02:30:00Z" }])));
    });
    vi.stubGlobal("fetch", f);
    render(<SupportRequestsPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    expect(await screen.findByText("Blank PDF on export")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Screenshot attached to the report" })).toBeTruthy();
    expect(screen.getByText("Happens on Safari")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Answer to the customer" }), { target: { value: "Reproduced it." } });
    fireEvent.click(screen.getByRole("button", { name: "Looking into it" }));
    expect(await screen.findByText("Reproduced it.", { selector: "li *, li" })).toBeTruthy();
    const post = f.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(post[0]).toBe("/api/admin/support/r1");
    expect(JSON.parse(String(post[1]!.body))).toEqual({ status: "looking_into_it", note: "Reproduced it." });
    await waitFor(() => expect(screen.getByText("0 waiting for an answer · 1 in total")).toBeTruthy());
  });
  it("a request answered with a note only is not called unanswered (review round 50)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ requests: [{ ...ROW, answered_at: "2026-12-26T03:00:00Z" }, { ...ROW, id: "r2", title: "Login loops" }] }))));
    render(<SupportRequestsPage />);
    expect(await screen.findByText("1 waiting for an answer · 2 in total")).toBeTruthy();
    expect(screen.getByText(/Acme · Dana · bug · sent .* Answered with a note, no status yet · 1 reply from them/)).toBeTruthy();
    expect(screen.getByText("Export is blank").closest("li")!.className).toContain("border-default");
    expect(screen.getByText("Login loops").closest("li")!.className).toContain("border-brand");
  });
  it("a request the sender wrote to again after support answered waits again, and says so (C-COM-14 notifications)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ requests: [{ ...ROW, status: "need_more_info", answered_at: "2026-12-26T03:00:00Z", last_reply_at: "2026-12-26T04:00:00Z" }, { ...ROW, id: "r2", title: "Login loops", status: "fixed", answered_at: "2026-12-26T05:00:00Z", last_reply_at: "2026-12-26T04:00:00Z" }] }))));
    render(<SupportRequestsPage />);
    expect(await screen.findByText("1 waiting for an answer · 2 in total")).toBeTruthy();
    expect(screen.getByText(/Asked them for more · 1 reply from them · they wrote again since your answer/)).toBeTruthy();
    expect(screen.getByText("Export is blank").closest("li")!.className).toContain("border-brand");
    expect(screen.getByText("Login loops").closest("li")!.className).toContain("border-default");
  });
  it("a refresh that fails keeps the list and the open request, and says so; a refusal is said in the route's words (review round 50)", async () => {
    let lists = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => {
      if (u === "/api/admin/support") {
        lists += 1;
        return lists === 1 ? new Response(JSON.stringify({ requests: [ROW] })) : new Response(JSON.stringify({ error: "The database does not count this account as EloState support, so the inbox can't be read." }), { status: 403 });
      }
      if (i?.method === "POST") return new Response(JSON.stringify({ saved: true }));
      return new Response(JSON.stringify(detail([])));
    }));
    render(<SupportRequestsPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    expect(await screen.findByText("Blank PDF on export")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Answer to the customer" }), { target: { value: "On it." } });
    fireEvent.click(screen.getByRole("button", { name: "Note only" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^The database does not count this account as EloState support, so the inbox can't be read\./);
    expect(screen.getByText("Export is blank")).toBeTruthy();
    expect(screen.getByText("Blank PDF on export")).toBeTruthy();
  });
  it("an answer that landed but whose request could not be read again says so (cross-exam round 50)", async () => {
    let details = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => {
      if (u === "/api/admin/support") return new Response(JSON.stringify({ requests: [ROW] }));
      if (i?.method === "POST") return new Response(JSON.stringify({ saved: true }));
      details += 1;
      return details === 1 ? new Response(JSON.stringify(detail([]))) : new Response("{}", { status: 500 });
    }));
    render(<SupportRequestsPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    fireEvent.change(await screen.findByRole("textbox", { name: "Answer to the customer" }), { target: { value: "On it." } });
    fireEvent.click(screen.getByRole("button", { name: "Note only" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Sent\. The thread could not be read again, so it is not shown here yet\./);
  });
  it("a first read refused shows the route's sentence (review round 50)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "The database does not count this account as EloState support, so the inbox can't be read." }), { status: 403 })));
    render(<SupportRequestsPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/^The database does not count this account as EloState support/);
    expect(screen.queryByText("No support requests yet.")).toBeNull();
  });
  it("a screenshot that is not an inline image is not loaded (cross-exam round 50)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u === "/api/admin/support" ? new Response(JSON.stringify({ requests: [ROW] })) : new Response(JSON.stringify({ ...detail([]), feedback: { ...detail([]).feedback, payload: { screenshot_data_url: "https://attacker.example/pixel.png" } } })))));
    render(<SupportRequestsPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    expect(await screen.findByText("Blank PDF on export")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });
  it("a failed detail read keeps Try again, and says a second failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u === "/api/admin/support" ? new Response(JSON.stringify({ requests: [ROW] })) : new Response("{}", { status: 500 }))));
    render(<SupportRequestsPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t load this request\./);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/It still did not load\./));
  });
});
