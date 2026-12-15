import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/dissect/topics and /api/dissect/topics/[id] — a failed read answers 500 (review 2026-12-14), never an empty
 * list ("Nothing saved yet") or a 404 on a saved dissection that exists. A genuine not-found stays a 404.
 */
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } })),
}));
vi.mock("@/lib/data/dissect", () => ({ listDissectTopics: vi.fn(), getDissectTopic: vi.fn(), saveDissectTopic: vi.fn() }));

import { listDissectTopics, getDissectTopic } from "@/lib/data/dissect";
import { GET as LIST } from "../route";
import { GET as ONE } from "../[id]/route";

const one = () => ONE({} as Parameters<typeof ONE>[0], { params: Promise.resolve({ id: "9948c645-c094-4477-84f4-c7acdbeb2bb6" }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("dissect topics — a failed read is a failure", () => {
  it("the list answers 500 when the read fails", async () => {
    vi.mocked(listDissectTopics).mockRejectedValue(new Error("Failed to load the saved topics: timeout"));
    expect((await LIST()).status).toBe(500);
  });
  it("the list answers the topics when the read lands", async () => {
    vi.mocked(listDissectTopics).mockResolvedValue([]);
    const res = await LIST();
    expect(res.status).toBe(200);
    expect((await res.json()).topics).toEqual([]);
  });
  it("one topic answers 500 on a read error, and 404 only when it is not there", async () => {
    vi.mocked(getDissectTopic).mockRejectedValueOnce(new Error("Failed to load the saved topic: timeout"));
    expect((await one()).status).toBe(500);
    vi.mocked(getDissectTopic).mockResolvedValueOnce(null);
    expect((await one()).status).toBe(404);
  });
});
