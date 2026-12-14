import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * corpusForPrompt — a failed playbook read still runs the prompt without it, as before, but now says why in the log
 * (review 2026-12-15). Before, 24 call sites swallowed the error with `.catch(() => null)`.
 */
const st = vi.hoisted(() => ({ corpus: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getCurrentSalesCorpus: st.corpus }));

import { corpusForPrompt } from "../corpusForPrompt";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("corpusForPrompt", () => {
  it("passes the stored corpus through and asks for the kind it was given", async () => {
    st.corpus.mockResolvedValue({ content: "Open with the neighbor story", createdAt: "x", createdById: null });
    const c = await corpusForPrompt("test/where", "co1", "product");
    expect(c?.content).toBe("Open with the neighbor story");
    expect(st.corpus).toHaveBeenCalledWith("co1", "product");
  });

  it("defaults to the methodology", async () => {
    st.corpus.mockResolvedValue(null);
    expect(await corpusForPrompt("test/where", "co1")).toBeNull();
    expect(st.corpus).toHaveBeenCalledWith("co1", "methodology");
  });

  it("a failed read returns null AND logs where, which kind and why", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    st.corpus.mockRejectedValue(new Error("Failed to load the sales corpus: timeout"));
    expect(await corpusForPrompt("app/api/coach/sales-session/roleplay", "co1")).toBeNull();
    const line = String(err.mock.calls[0]![0]);
    expect(line).toContain("[app/api/coach/sales-session/roleplay]");
    expect(line).toContain("methodology corpus not loaded");
    expect(line).toContain("timeout");
    err.mockRestore();
  });
});
