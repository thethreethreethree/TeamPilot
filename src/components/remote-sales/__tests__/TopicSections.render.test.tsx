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

  it("a split with no answer and a re-read that works: says they were read again, and shows the sections it found", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      return new Response(JSON.stringify({ sections: reads === 1 ? null : SECTIONS, lines: 10, of: 10, hasTranscript: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    expect(await screen.findByText("The server did not answer, so this call may have been split already. Its sections were read again: check them before splitting it again.")).toBeTruthy();
    expect(screen.getByText("Pricing")).toBeTruthy();
  });
  it("a split with no answer and a re-read that fails: says they could not be read, and keeps the panel", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ sections: null, hasTranscript: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    expect(await screen.findByText(/^The server did not answer, so this call may have been split already, and its sections could not be read again\. Press Try again to read them, and check them before splitting it again\./)).toBeTruthy();
    expect(screen.queryByText(/were read again/)).toBeNull();
    expect(screen.getByText(/Split this call by what was discussed/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
  });

  // (sweep 2026-12-25) The line said to reload the page; Try again reads the sections in place and settles it.
  it.each(["works", "fails"] as const)("Try again after a split whose read failed: a read that %s settles or keeps the line", async (third) => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      reads += 1;
      if (reads === 2 || (reads > 2 && third === "fails")) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ sections: reads === 1 ? null : SECTIONS, lines: 10, of: 10, hasTranscript: true }));
    }));
    render(<TopicSections sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Show topic sections/ }));
    const line = await screen.findByText(/could not be read again\. Press Try again/);
    expect(line.getAttribute("role")).toBe("status");
    // One Try again: the refresh notice says the same and stands aside while this line is on screen.
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    expect(screen.queryByText(/The last refresh of the topic sections did not finish/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    if (third === "works") {
      expect(await screen.findByText("The server did not answer, so this call may have been split already. Its sections were read again: check them before splitting it again.")).toBeTruthy();
      expect(screen.getByText("Pricing")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    } else {
      await waitFor(() => expect(reads).toBe(3));
      await waitFor(() => expect(screen.getByRole("button", { name: "Try again" }).hasAttribute("disabled")).toBe(false));
      expect(screen.getByText(/could not be read again\. Press Try again/)).toBeTruthy();
      expect(screen.queryByText("Pricing")).toBeNull();
    }
  });
});
