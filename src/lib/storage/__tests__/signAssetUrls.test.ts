import { describe, it, expect, vi, beforeEach } from "vitest";

/** signAssetUrls — many recordings signed in ONE storage request (the library signed each item serially, 2026-12-06). */
const st = vi.hoisted(() => ({
  calls: [] as Array<{ paths: string[]; expires: number }>,
  reply: { data: null as unknown, error: null as unknown },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[], expires: number) => {
          st.calls.push({ paths, expires });
          return st.reply;
        },
      }),
    },
  }),
}));
import { signAssetUrls } from "../assets";

beforeEach(() => {
  st.calls = [];
  st.reply = { data: null, error: null };
});

describe("signAssetUrls", () => {
  it("one request for every distinct path; each path gets its own link", async () => {
    st.reply = { data: [{ path: "a", error: null, signedUrl: "https://s/a" }, { path: "b", error: null, signedUrl: "https://s/b" }], error: null };
    const m = await signAssetUrls(["a", "b", "a"], 3600);
    expect(st.calls).toEqual([{ paths: ["a", "b"], expires: 3600 }]);
    expect(m.get("a")).toBe("https://s/a");
    expect(m.get("b")).toBe("https://s/b");
  });

  it("a path the storage refuses gets no link; the others still do", async () => {
    st.reply = { data: [{ path: "a", error: "Object not found", signedUrl: "https://s/a-should-not-be-used" }, { path: "b", error: null, signedUrl: "https://s/b" }], error: null };
    const m = await signAssetUrls(["a", "b"]);
    expect(m.get("a")).toBeNull();
    expect(m.get("b")).toBe("https://s/b");
  });

  it("a failed request gives no links rather than throwing; nothing to sign makes no request", async () => {
    st.reply = { data: null, error: { message: "boom" } };
    const m = await signAssetUrls(["a"]);
    expect(m.get("a")).toBeNull();
    st.calls = [];
    expect((await signAssetUrls([])).size).toBe(0);
    expect(st.calls).toEqual([]);
  });
});
