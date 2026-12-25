// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { ApiKeysPanel } from "../ApiKeysPanel";

/**
 * API keys (sweep 2026-12-25): a name typed while a key is made, or while another is revoked, stays; a key whose making
 * got no answer holds Make a key until the name changes, and one that the list shows was made says so.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const KEY = { id: "k1", name: "Warehouse", prefix: "els_abc", scopes: ["read"], createdAt: "2026-11-27T00:00:00Z", revokedAt: null as string | null, requests24h: 0, lastUsedAt: null };
type Post = "ok" | "drop" | "drop-landed";
function mount(post: Post) {
  const st = { posts: 0, release: () => {}, keys: [{ ...KEY }] };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    if (String(u).endsWith("/usage")) return new Response(JSON.stringify({ lines: [], partial: false }));
    if (init?.method === "POST") {
      st.posts += 1;
      const b = JSON.parse(String(init.body)) as { name?: string; revoke?: string };
      await new Promise<void>((r) => { st.release = r; });
      if (b.revoke) { st.keys = st.keys.map((k) => (k.id === b.revoke ? { ...k, revokedAt: "2026-12-25T00:00:00Z" } : k)); return new Response(JSON.stringify({ ok: true })); }
      if (post !== "drop") st.keys.push({ ...KEY, id: `n${st.posts}`, name: b.name ?? "" });
      if (post === "ok") return new Response(JSON.stringify({ key: "els_SECRET" }));
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify({ keys: st.keys }));
  }));
  render(<ApiKeysPanel />);
  return st;
}
const nameBox = () => screen.getByLabelText("Key name") as HTMLInputElement;
const make = () => screen.getByRole("button", { name: "Make a key" }) as HTMLButtonElement;

describe("API keys: what was typed, and a key with no answer", () => {
  it("a name changed while the key was made is kept", async () => {
    const st = mount("ok");
    await screen.findByText("Warehouse");
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(make());
    fireEvent.change(nameBox(), { target: { value: "Claude desktop" } });
    await act(async () => { st.release(); });
    await screen.findByText("els_SECRET");
    expect(nameBox().value).toBe("Claude desktop");
  });

  it("revoking a key leaves a name being typed alone", async () => {
    const st = mount("ok");
    await screen.findByText("Warehouse");
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(screen.getByRole("button", { name: "Revoke…" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await act(async () => { st.release(); });
    await screen.findByText(/^revoked /);
    expect(nameBox().value).toBe("Claude");
  });

  it("no answer and not in the list: Make a key holds until the name changes", async () => {
    const st = mount("drop");
    await screen.findByText("Warehouse");
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(make());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/this key may have been made\. Check the keys below/)).toBeTruthy();
    expect(make().disabled).toBe(true);
    fireEvent.click(make());
    expect(st.posts).toBe(1);
    fireEvent.change(nameBox(), { target: { value: "Claude 2" } });
    expect(make().disabled).toBe(false);
  });

  it("no answer but the list shows the key: it says it was made and clears the name", async () => {
    const st = mount("drop-landed");
    await screen.findByText("Warehouse");
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(make());
    await act(async () => { st.release(); });
    expect(await screen.findByText(/The key "Claude" was made, but the server's answer with it was lost/)).toBeTruthy();
    await waitFor(() => expect(nameBox().value).toBe(""));
    expect(screen.queryByText(/may have been made/)).toBeNull();
  });
});
