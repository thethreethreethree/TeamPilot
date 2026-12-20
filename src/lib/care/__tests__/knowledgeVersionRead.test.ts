import { describe, it, expect, vi } from "vitest";
import { makeSupabaseClient } from "@/lib/data/__tests__/_supabaseMock";

/**
 * A failed read of the latest knowledge version is said as such (review 2026-12-21). It used to compute version 1,
 * hit the unique key on insert, and tell the admin another upload had just landed.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { addKnowledgeVersion, retractKnowledge } from "../knowledgeDocs";

describe("knowledge version read", () => {
  it("an upload stops with a plain error, and nothing is inserted", async () => {
    const calls: Array<[string, unknown[]]> = [];
    vi.mocked(createClient).mockResolvedValue(makeSupabaseClient({ care_knowledge_documents: { data: null, error: { message: "timeout" } } }, calls) as never);
    const r = await addKnowledgeVersion({ companyId: "co1", title: "FAQ", filename: "faq.md", content: "# FAQ", createdBy: "u1" } as never);
    expect(r).toEqual({ ok: false, error: "Couldn't read the current knowledge version. Please try again." });
    expect(calls.some(([m]) => m === "insert")).toBe(false);
  });
  it("a retraction stops the same way", async () => {
    const calls: Array<[string, unknown[]]> = [];
    vi.mocked(createClient).mockResolvedValue(makeSupabaseClient({ care_knowledge_documents: { data: null, error: { message: "timeout" } } }, calls) as never);
    const r = await retractKnowledge({ companyId: "co1", createdBy: "u1" });
    expect(r.ok).toBe(false);
    expect(calls.some(([m]) => m === "insert")).toBe(false);
  });
});
