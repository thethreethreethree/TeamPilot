// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { TopicGroups } from "../TopicGroups";

/** A refused topic-groups read says the route's own sentence (supervisor round 5: the lines never said why). */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const GROUPS = [{ id: "g1", name: "price", members: ["pricing", "monthly price"], source: "manager" }, { id: "g2", name: "tv", members: ["hbo", "hbo add-on"], source: "manager" }];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Topic groups: why a read failed", () => {
  it("a refused first read says the route's sentence; a signed-out one says to sign in again", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ error: "Turn on Remote Sales to use topic groups." }, 403)));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    expect(await screen.findByText(/Couldn't load the topic groups: Turn on Remote Sales to use topic groups\./)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(() => json({ error: "Not authenticated." }, 401)));
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    expect(await screen.findByText(/Couldn't load the topic groups: Your sign-in has ended\. Sign in again\./)).toBeTruthy();
  });
  it("a refused refresh keeps the groups and says the sentence; reads never come from a cache", async () => {
    let reads = 0;
    const f = vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") return json({ ok: true });
      reads += 1;
      return reads === 1 ? json({ canManage: true, groups: GROUPS }) : json({ error: "You can no longer manage topic groups." }, 403);
    });
    vi.stubGlobal("fetch", f);
    render(<TopicGroups module="remote_sales" onChanged={() => {}} />);
    await screen.findByText("tv");
    fireEvent.click(screen.getAllByRole("button", { name: "Ungroup" })[0]!);
    const notice = await screen.findByText(/You can no longer manage topic groups\. What is shown is from the last load/);
    expect(notice.textContent).not.toContain("Couldn't refresh");
    expect(screen.getByText("tv")).toBeTruthy();
    const gets = f.mock.calls.filter(([, i]) => !i?.method);
    expect(gets.length).toBeGreaterThan(1);
    for (const [, i] of gets) expect(i).toEqual({ cache: "no-store" });
  });
});
