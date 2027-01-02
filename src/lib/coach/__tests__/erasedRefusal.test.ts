import { describe, it, expect } from "vitest";
import { CALL_ERASED_LINE, callErasedResponse, callIsErased, isCallErasedRefusal } from "../erasedRefusal";

/** Supervisor round 71: one check and one sentence for a write refused because the call was erased (0615, 0616). */
describe("erased-call refusal", () => {
  it("recognises the database's refusal in a Supabase error, an Error or a string", () => {
    expect(isCallErasedRefusal({ message: "RSS: call erased (coaching_sessions.erased_at); nothing more is stored for it", code: "P0001" })).toBe(true);
    expect(isCallErasedRefusal(new Error("RSS: call erased"))).toBe(true);
    expect(isCallErasedRefusal("RSS: call erased")).toBe(true);
  });
  it("does not mistake any other failure for it", () => {
    expect(isCallErasedRefusal(null)).toBe(false);
    expect(isCallErasedRefusal(undefined)).toBe(false);
    expect(isCallErasedRefusal({ message: "duplicate key value violates unique constraint" })).toBe(false);
    expect(isCallErasedRefusal({ code: "P0001" })).toBe(false);
    expect(isCallErasedRefusal(new Error("RSS: recording deleted"))).toBe(false);
  });
  it("answers 410 with the one sentence and erased: true", async () => {
    const r = callErasedResponse();
    expect(r.status).toBe(410);
    expect(await r.json()).toEqual({ error: CALL_ERASED_LINE, erased: true });
  });
  const db = (result: { data: unknown; error: unknown } | "throw") => ({
    from: (t: string) => {
      expect(t).toBe("coaching_sessions");
      return {
        select: (c: string) => {
          expect(c).toBe("erased_at");
          return { eq: () => ({ maybeSingle: async () => { if (result === "throw") throw new Error("boom"); return result; } }) };
        },
      };
    },
  });
  it("reads whether the call is erased, and says null when it can't tell", async () => {
    expect(await callIsErased(db({ data: { erased_at: "2027-01-02T10:00:00Z" }, error: null }), "s1")).toBe(true);
    expect(await callIsErased(db({ data: { erased_at: null }, error: null }), "s1")).toBe(false);
    expect(await callIsErased(db({ data: null, error: { message: "column erased_at does not exist" } }), "s1")).toBeNull();
    expect(await callIsErased(db({ data: null, error: null }), "s1")).toBeNull();
    expect(await callIsErased(db("throw"), "s1")).toBeNull();
  });
});
