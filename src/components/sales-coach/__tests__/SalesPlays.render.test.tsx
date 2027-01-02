// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SalesPlays } from "../SalesPlays";

/**
 * Sales plays (gap C-AI-48, 2027-01-02): a manager launches a play; an unclear answer keeps the choices and the press's
 * key, so pressing Launch again is the same launch; a refusal is said; a rep sees the list without Launch.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const list = (canManage: boolean, plays: unknown[] = []) => ({ available: true, today: "2027-01-10", canManage, plays });
type Call = { url: string; body?: Record<string, unknown> };
function stub(route: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return route(url, init);
    }),
  );
  return calls;
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const trackers = [
  { id: "t1", name: "Bundle" },
  { id: "t2", name: "Budget" },
];

async function fillAndLaunch() {
  fireEvent.click(await screen.findByRole("button", { name: "Launch a play" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Spring bundle" } });
  fireEvent.click(screen.getByLabelText("Bundle"));
  fireEvent.click(screen.getByRole("button", { name: "Launch" }));
}

describe("SalesPlays", () => {
  it("a rep sees the plays without Launch", async () => {
    stub(() => json(list(false, [{ id: "p1", name: "Spring", why: "Because", repIds: null, startsOn: "2027-01-01", endsOn: null, stoppedAt: null, status: "on", messages: [{ id: "t1", name: "Bundle", live: true }] }])));
    render(<SalesPlays liveTrackers={trackers} />);
    await screen.findByText("Spring");
    expect(screen.getByText("On")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Launch a play" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });
  it("an unclear answer keeps the choices and the key; pressing again sends the same key", async () => {
    let posts = 0;
    const calls = stub((url, init) => {
      if (init?.method === "POST") {
        posts += 1;
        if (posts === 1) throw new TypeError("network");
        return json({ id: "new" }, 201);
      }
      return json(list(true));
    });
    render(<SalesPlays liveTrackers={trackers} />);
    await fillAndLaunch();
    await screen.findByText(/Couldn.t tell whether the play was launched/);
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Spring bundle");
    fireEvent.click(screen.getByRole("button", { name: "Launch" }));
    await waitFor(() => expect(posts).toBe(2));
    const sent = calls.filter((c) => c.body).map((c) => c.body!);
    expect(sent[0]!.clientKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent[1]!.clientKey).toBe(sent[0]!.clientKey);
    expect(sent[0]).toMatchObject({ name: "Spring bundle", trackerIds: ["t1"], repIds: null, startsOn: "2027-01-10", endsOn: null });
    await waitFor(() => expect(screen.queryByRole("form", { name: "Launch a play" })).toBeNull());
  });
  it("a refusal is said and a later press is a new launch", async () => {
    let posts = 0;
    const calls = stub((url, init) => {
      if (init?.method === "POST") {
        posts += 1;
        return posts === 1 ? json({ error: "One of the messages was switched off or is still a draft. Pick live messages." }, 400) : json({ id: "new" }, 201);
      }
      return json(list(true));
    });
    render(<SalesPlays liveTrackers={trackers} />);
    await fillAndLaunch();
    expect((await screen.findByRole("alert")).textContent).toMatch(/switched off or is still a draft/);
    fireEvent.click(screen.getByRole("button", { name: "Launch" }));
    await waitFor(() => expect(posts).toBe(2));
    const sent = calls.filter((c) => c.body).map((c) => c.body!);
    expect(sent[1]!.clientKey).not.toBe(sent[0]!.clientKey);
  });
  it("Launch stays off until the play has a name and a message", async () => {
    stub(() => json(list(true)));
    render(<SalesPlays liveTrackers={trackers} />);
    fireEvent.click(await screen.findByRole("button", { name: "Launch a play" }));
    const btn = screen.getByRole("button", { name: "Launch" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Spring" } });
    expect(btn.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Budget"));
    expect(btn.disabled).toBe(false);
  });
  it("the report names how often the play was run", async () => {
    stub((url) =>
      url.includes("/report")
        ? json({ calls: 4, ran: 1, rate: 0.25, switchedOff: [], messages: [{ trackerId: "t1", name: "Bundle", said: 2, rate: 0.5 }], reps: [{ repId: "r1", name: "Rae Rep", calls: 4, ran: 1, rate: 0.25 }], deals: null })
        : json(list(true, [{ id: "p1", name: "Spring", why: null, repIds: null, startsOn: "2027-01-01", endsOn: null, stoppedAt: null, status: "on", messages: [{ id: "t1", name: "Bundle", live: true }] }])),
    );
    render(<SalesPlays liveTrackers={trackers} />);
    fireEvent.click(await screen.findByRole("button", { name: "Report" }));
    await screen.findByText(/of 4 calls ran the play/);
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByText("Rae Rep")).toBeTruthy();
  });
});
