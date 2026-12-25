// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";
import { ApiKeysPanel } from "../ApiKeysPanel";

/**
 * API keys (sweep 2026-12-25): a name typed while a key is made, or while another is revoked, stays; a key whose making
 * got no answer holds Make a key ("Make a key again anyway" once the list read shows it is not there), and one that
 * the list shows was made says so.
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

  // Supervisor round 39, broken 2: a key the list read again did not show could only be made again under a new name.
  it("no answer and not in the list: Make a key again anyway sends the same key once; editing brings back Make a key", async () => {
    const st = mount("drop");
    await screen.findByText("Warehouse");
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(make());
    await act(async () => { st.release(); });
    expect((await screen.findByText(/this key is not in the keys read just now/)).textContent).toBe(
      "The server did not answer, and this key is not in the keys read just now, so it was probably not made: pressing Make a key again anyway sends it once more.",
    );
    expect(nameBox().value).toBe("Claude");
    fireEvent.change(nameBox(), { target: { value: "Claude 2" } });
    expect(make().disabled).toBe(false);
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    const again = screen.getByRole("button", { name: "Make a key again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    const posts = vi.mocked(fetch).mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(posts[1]![1]?.body).toBe(posts[0]![1]?.body);
    await act(async () => { st.release(); });
    expect(st.posts).toBe(2);
  });

  it("no answer and the keys could not be read: Make a key waits, claims no read, and Try again settles it", async () => {
    const st = mount("drop");
    await screen.findByText("Warehouse");
    let listFails = true;
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (u, init) => {
      if (st.posts > 0 && listFails && !init?.method && !String(u).endsWith("/usage")) return new Response("{}", { status: 500 });
      return inner(u as string, init);
    });
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(make());
    await act(async () => { st.release(); });
    const line = await screen.findByText(/and the keys could not be read again\. Check in a moment: making it again would make two if the first one went\./);
    expect(line.closest("[role]")?.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/read just now/)).toBeNull();
    expect(make().disabled).toBe(true);
    listFails = false;
    await act(async () => { fireEvent.click(within(line.closest("[role]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByRole("button", { name: "Make a key again anyway" })).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  // Cross-exam round 39, D1: with the keys never loaded, an older key by the same name was taken for this one. Sweep
  // 2026-12-25: its creation time, made well before the press, now says outright that it is an earlier key.
  it("keys never loaded, no answer, and the read shows an older key by this name: not called made, and the line says it is an earlier one", async () => {
    let firstListRead = true;
    const st = mount("drop");
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (u, init) => {
      if (firstListRead && !init?.method && !String(u).endsWith("/usage")) { firstListRead = false; return new Response("{}", { status: 500 }); }
      return inner(u as string, init);
    });
    cleanup();
    render(<ApiKeysPanel />);
    await screen.findByText("Couldn't load API keys.");
    fireEvent.change(nameBox(), { target: { value: "Warehouse" } });
    fireEvent.click(make());
    await waitFor(() => expect(st.posts).toBe(1));
    await act(async () => { st.release(); });
    expect((await screen.findByText(/include one named/)).textContent).toBe(
      "The server did not answer. The keys read just now include one named \u201cWarehouse\u201d, but it was made before this press, so it is an earlier key and this press probably did not make one: pressing Make a key again anyway sends it once more.",
    );
    expect(screen.queryByText(/was made, but the server's answer with it was lost/)).toBeNull();
    expect(nameBox().value).toBe("Warehouse");
    expect((screen.getByRole("button", { name: "Make a key again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  // Sweep 2026-12-25: with the keys never loaded, the creation time of the key by this name decides it where it can.
  async function neverLoadedThenMake(listed: (typeof KEY)[]) {
    let firstListRead = true;
    const st = { posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
      if (String(u).endsWith("/usage")) return new Response(JSON.stringify({ lines: [], partial: false }));
      if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
      if (firstListRead) { firstListRead = false; return new Response("{}", { status: 500 }); }
      return new Response(JSON.stringify({ keys: listed }));
    }));
    render(<ApiKeysPanel />);
    await screen.findByText("Couldn't load API keys.");
    fireEvent.change(nameBox(), { target: { value: "Warehouse" } });
    fireEvent.click(make());
    return st;
  }
  // Review round 44: the time decides it only within a clock margin, so the sentence names when the key was made.
  const madeAt = (iso: string) => `A key named "Warehouse" was made at ${new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. If that was this press, the server's answer with it was lost, so it can't be shown: revoke it and make another. If it was made before you pressed, it is an earlier key that still works.`;
  it("keys never loaded, and the key by this name was made just now: it was made by this press, and the line says when", async () => {
    const iso = new Date().toISOString();
    await neverLoadedThenMake([{ ...KEY, createdAt: iso }]);
    expect((await screen.findByText(/^A key named "Warehouse" was made at /)).textContent).toBe(madeAt(iso));
    await waitFor(() => expect(nameBox().value).toBe(""));
  });
  it("keys never loaded, and a key made within the clock margin before the press counts as this press, named by its time", async () => {
    const iso = new Date(Date.now() - 60_000).toISOString();
    await neverLoadedThenMake([{ ...KEY, createdAt: iso }]);
    expect((await screen.findByText(/^A key named "Warehouse" was made at /)).textContent).toBe(madeAt(iso));
  });
  it("keys never loaded, two keys by this name within the margin: the newest one's time is named", async () => {
    const older = new Date(Date.now() - 110_000).toISOString();
    const newer = new Date(Date.now() + 120_000).toISOString();
    await neverLoadedThenMake([{ ...KEY, createdAt: older }, { ...KEY, id: "k2", createdAt: newer }]);
    expect((await screen.findByText(/^A key named "Warehouse" was made at /)).textContent).toBe(madeAt(newer));
  });
  it("keys never loaded, and the key's time cannot be read: still unclear, never called made", async () => {
    await neverLoadedThenMake([{ ...KEY, createdAt: "" }]);
    expect(await screen.findByText(/so it may be an earlier key: check it before revoking anything/)).toBeTruthy();
    expect(screen.queryByText(/was made, but the server's answer/)).toBeNull();
    expect(nameBox().value).toBe("Warehouse");
  });

  // Review round 41, AKP3: every scope is part of what is held, so changing one is a different key and frees Make a key.
  it.each(["Also for AI assistants (MCP)", "Also uploads calls", "Also adds people to flows", "Also books next calls", "Also logs emails and messages"])(
    "a held key: ticking %s brings back the plain Make a key",
    async (label) => {
      const st = mount("drop");
      await screen.findByText("Warehouse");
      fireEvent.change(nameBox(), { target: { value: "Claude" } });
      fireEvent.click(make());
      await act(async () => { st.release(); });
      await screen.findByRole("button", { name: "Make a key again anyway" });
      fireEvent.click(screen.getByLabelText(label));
      expect(screen.queryByRole("button", { name: "Make a key again anyway" })).toBeNull();
      expect(make().disabled).toBe(false);
      expect(screen.queryByText(/this key is not in the keys read just now/)).toBeNull();
      fireEvent.click(screen.getByLabelText(label));
      expect(screen.getByRole("button", { name: "Make a key again anyway" })).toBeTruthy();
    },
  );
  it("a held key: changing the trusted addresses brings back the plain Make a key", async () => {
    const st = mount("drop");
    await screen.findByText("Warehouse");
    fireEvent.change(nameBox(), { target: { value: "Claude" } });
    fireEvent.click(make());
    await act(async () => { st.release(); });
    await screen.findByRole("button", { name: "Make a key again anyway" });
    fireEvent.change(screen.getByLabelText("Trusted addresses"), { target: { value: "203.0.113.7" } });
    expect(screen.queryByRole("button", { name: "Make a key again anyway" })).toBeNull();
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
