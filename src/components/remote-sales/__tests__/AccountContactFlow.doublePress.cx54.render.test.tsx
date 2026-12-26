// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AccountContactFlow } from "@/components/remote-sales/AccountContactFlow";

/**
 * cx54 (survivor M17): Add is off while an enrol is in flight, so a second press can't send a second enrol whose 409
 * ("already in that flow") would replace the success line. No shipped test presses twice.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AccountContactFlow · one enrol per press (cx54)", () => {
  it("a second press while the first is in flight sends nothing", async () => {
    let release: (r: Response) => void = () => {};
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/coach/remote/engage/flows") return new Response(JSON.stringify({ flows: [{ id: "f1", name: "Renewal touch" }] }));
      posts.push(init?.body);
      return new Promise<Response>((res) => (release = res));
    }));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[{ id: "d1", name: "Renewal 2027" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    await screen.findByRole("option", { name: "Renewal touch" });
    fireEvent.change(screen.getByRole("combobox", { name: "Flow for Ann" }), { target: { value: "f1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByRole("button", { name: "Adding…" });
    fireEvent.click(screen.getByRole("button", { name: "Adding…" }));
    expect(posts).toHaveLength(1);
    release(new Response(JSON.stringify({ id: "e1" })));
    await screen.findByRole("status");
  });
});
