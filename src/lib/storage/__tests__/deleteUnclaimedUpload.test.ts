import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A refused or unsaved signed upload is removed from the bucket (C.A.R.E review 2026-12-21), but only while no record
 * holds its path, so a concurrent confirm that did save it keeps its bytes.
 */
vi.mock("server-only", () => ({}));
const remove = vi.fn(async () => ({ error: null }));
const st = vi.hoisted(() => ({ heldBy: "none" as "none" | "files" }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ remove }) },
    from: (t: string) => ({
      select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: st.heldBy === "files" && t === "files" ? [{ id: "f1" }] : [], error: null }) }) }) }),
    }),
  }),
}));

import { deleteUnclaimedUpload } from "../confirmPath";

const CO = "11111111-1111-4111-8111-111111111111";
const PATH = `${CO}/2026/12/22222222-2222-4222-8222-222222222222.png`;

beforeEach(() => vi.clearAllMocks());

describe("deleteUnclaimedUpload", () => {
  it("removes an upload no record holds", async () => {
    st.heldBy = "none";
    await deleteUnclaimedUpload(CO, PATH);
    expect(remove).toHaveBeenCalledWith([PATH]);
  });
  it("keeps bytes a saved file now holds", async () => {
    st.heldBy = "files";
    await deleteUnclaimedUpload(CO, PATH);
    expect(remove).not.toHaveBeenCalled();
  });
  it("never touches a path the sign step did not mint for this company", async () => {
    st.heldBy = "none";
    await deleteUnclaimedUpload(CO, `${CO}/logos/brand.png`);
    expect(remove).not.toHaveBeenCalled();
  });
  it("a cleanup that throws is swallowed", async () => {
    remove.mockRejectedValueOnce(new Error("storage down"));
    st.heldBy = "none";
    await expect(deleteUnclaimedUpload(CO, PATH)).resolves.toBeUndefined();
  });
});
