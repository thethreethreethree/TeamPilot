// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TopicSections } from "../TopicSections";

/** Topic sections on the call page: nothing runs until asked; each section plays the call from where it starts. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const SECTIONS = [{ label: "Introductions", fromSeq: 1, toSeq: 4, startMs: 0, endMs: 30_000, share: 0.4 }, { label: "Pricing", fromSeq: 5, toSeq: 10, startMs: 95_000, endMs: 200_000, share: 0.6 }];

describe("TopicSections", () => {
  it("asks before the AI read, then shows the sections; a section seeks the call", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push("run");
        return new Response(JSON.stringify({ sections: SECTIONS, lines: 10, of: 10 }));
      }
      return new Response(JSON.stringify({ sections: null, hasTranscript: true }));
    }));
    const onSeek = vi.fn();
    render(<TopicSections sessionId="s1" onSeek={onSeek} />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    expect(posts).toEqual(["run"]);
    fireEvent.click(await screen.findByRole("button", { name: /Pricing/ }));
    expect(onSeek).toHaveBeenCalledWith(95);
    expect(screen.getByText("60%")).toBeTruthy();
  });
  it("0484: a renamed topic shows its title and the AI's label; a manager renames it for every call", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push([u, JSON.parse(String(init.body))]);
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ sections: [{ ...SECTIONS[1], label: "Commercials", aiLabel: "Pricing" }, { ...SECTIONS[0], aiLabel: "Introductions" }], lines: 10, of: 10, hasTranscript: true, canRename: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText("Commercials")).toBeTruthy();
    expect(screen.getByText("AI: Pricing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rename the topic Introductions" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New title for Introductions" }), { target: { value: "Rapport" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts).toEqual([["/api/coach/remote/topic-titles", { aiLabel: "Introductions", title: "Rapport" }]]));
  });
  it("someone who isn't a manager sees no Rename", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sections: [{ ...SECTIONS[0], aiLabel: "Introductions" }], lines: 10, of: 10, hasTranscript: true, canRename: false }))));
    render(<TopicSections sessionId="s1" />);
    expect(await screen.findByText("Introductions")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull();
  });
  it("C-CI-16: each section lists its outline points; a section stored before points shows none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sections: [{ ...SECTIONS[0], points: ["Asked how renewals work today", "Agreed to a demo"] }, SECTIONS[1]], lines: 10, of: 10, hasTranscript: true, canRename: false }))));
    render(<TopicSections sessionId="s1" />);
    const list = await screen.findByRole("list", { name: "What Introductions covered" });
    expect(list.textContent).toContain("Asked how renewals work today");
    expect(list.textContent).toContain("Agreed to a demo");
    expect(screen.queryByRole("list", { name: "What Pricing covered" })).toBeNull();
  });
  it("no transcript yet: nothing shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ sections: null, hasTranscript: false }))));
    const { container } = render(<TopicSections sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});
