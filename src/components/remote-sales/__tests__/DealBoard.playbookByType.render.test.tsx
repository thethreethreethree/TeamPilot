// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The playbook picker per deal type (0511; gap C-ENAB-50). Pinned: the default shows first; choosing a type with no
 * playbook of its own says its deals use the default; a choice made for a type is saved with that type.
 */
import { PlaybookPicker } from "../DealBoard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const el = [{ letter: "B", name: "Budget", question: "?" }];
const GET = {
  playbook: { key: "bant", name: "BANT", elements: el },
  byType: { renewal: { key: "spiced", name: "SPICED", elements: [{ letter: "S", name: "Situation", question: "?" }] } },
  builtIns: { bant: { name: "BANT", elements: el }, spiced: { name: "SPICED", elements: el } },
};
const stub = (posts: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify(GET));
  }));

describe("PlaybookPicker by deal type", () => {
  it("shows the default, a type's own playbook, and the fallback for a type without one", async () => {
    stub([]);
    render(<PlaybookPicker onSaved={() => {}} />);
    await screen.findByText(/Now: BANT \(B\)/);
    const pick = screen.getByLabelText("Playbook for");
    fireEvent.change(pick, { target: { value: "renewal" } });
    expect(screen.getByText(/Now: SPICED \(S\)/)).toBeTruthy();
    fireEvent.change(pick, { target: { value: "upsell" } });
    expect(screen.getByText(/None of its own — .* deals use the default \(BANT\)/)).toBeTruthy();
  });
  it("saves a choice with its deal type; the default is saved without one", async () => {
    const posts: unknown[] = [];
    const saved = vi.fn();
    stub(posts);
    render(<PlaybookPicker onSaved={saved} />);
    await screen.findByText(/Now: BANT/);
    fireEvent.click(screen.getByText("Use SPICED"));
    await waitFor(() => expect(posts).toEqual([{ key: "spiced" }]));
    fireEvent.change(screen.getByLabelText("Playbook for"), { target: { value: "upsell" } });
    fireEvent.click(screen.getByText("Use BANT"));
    await waitFor(() => expect(posts[1]).toEqual({ key: "bant", dealType: "upsell" }));
    expect(saved).toHaveBeenCalledTimes(2);
  });
  it("a type with its own playbook can go back to the default; the default and a type without one can't", async () => {
    const posts: unknown[] = [];
    stub(posts);
    render(<PlaybookPicker onSaved={() => {}} />);
    await screen.findByText(/Now: BANT/);
    expect(screen.queryByText(/Use the default/)).toBeNull();
    const pick = screen.getByLabelText("Playbook for");
    fireEvent.change(pick, { target: { value: "upsell" } });
    expect(screen.queryByText(/Use the default/)).toBeNull();
    fireEvent.change(pick, { target: { value: "renewal" } });
    fireEvent.click(screen.getByText(/Use the default \(BANT\) for .* deals/));
    await waitFor(() => expect(posts).toEqual([{ key: "default", dealType: "renewal" }]));
  });
  it("writing your own for a type starts from that type's own custom playbook, not the default's", async () => {
    const custom = { key: "custom", name: "Renewal check", elements: [{ letter: "R", name: "Renewal date", question: "When?" }] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...GET, playbook: { key: "custom", name: "Ours", elements: el }, byType: { renewal: custom } }))));
    render(<PlaybookPicker onSaved={() => {}} />);
    await screen.findByText(/Now: Ours/);
    expect((screen.getByLabelText("Playbook name") as HTMLInputElement).value).toBe("Ours");
    fireEvent.change(screen.getByLabelText("Playbook for"), { target: { value: "renewal" } });
    expect((screen.getByLabelText("Playbook name") as HTMLInputElement).value).toBe("Renewal check");
    expect((screen.getByLabelText("Element 1 name") as HTMLInputElement).value).toBe("Renewal date");
    fireEvent.change(screen.getByLabelText("Playbook for"), { target: { value: "" } });
    expect((screen.getByLabelText("Playbook name") as HTMLInputElement).value).toBe("Ours");
  });
});
