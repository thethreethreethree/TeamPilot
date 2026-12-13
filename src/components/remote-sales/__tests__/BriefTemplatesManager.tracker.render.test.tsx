// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { BriefTemplatesManager } from "../BriefTemplatesManager";

/** C-AI-03: a question can be answered from a tracker — picked from the company's live trackers (drafts left out). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function stub() {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).includes("/trackers")) return new Response(JSON.stringify({ trackers: [{ id: T, name: "Pricing" }, { id: "d", name: "Draft one", draft: true }] }));
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: "n" }));
    }
    return new Response(JSON.stringify({ available: true, canManage: true, templates: [] }));
  }));
  return posts;
}

describe("BriefTemplatesManager tracker questions", () => {
  it("picking a tracker fills the question, drops instructions, and saves the tracker id", async () => {
    const posts = stub();
    render(<BriefTemplatesManager />);
    fireEvent.click(await screen.findByText("New template"));
    const pick = (await screen.findByLabelText("Question 1 answer from")) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["The AI reads the call", "Tracker: Pricing"]);
    fireEvent.change(pick, { target: { value: T } });
    expect((screen.getByLabelText("Question 1") as HTMLInputElement).value).toBe("Where did Pricing come up?");
    expect(screen.queryByLabelText("Question 1 instructions")).toBeNull();
    expect(screen.getByText(/no AI/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Calls" } });
    fireEvent.click(screen.getByText("Save template"));
    await screen.findByText(/Saved/);
    expect(posts[0]).toEqual({ name: "Calls", sections: [{ question: "Where did Pricing come up?", instructions: "", trackerId: T }] });
  });
});
