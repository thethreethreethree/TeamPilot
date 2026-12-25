import { describe, it, expect } from "vitest";
import { authoredCopies, readBackPost } from "../postReadBack";

const mine = (id: string) => ({ id, authorId: "me", body: "Ship it Friday" });
const theirs = { id: "x", authorId: "ana", body: "Ship it Friday" };

describe("team chat post read-back", () => {
  it("a new copy of my words means the post landed", async () => {
    const r = await readBackPost(async () => [mine("1")], "me", "Ship it Friday", 0);
    expect(r.landed).toBe(true);
    expect(r.messages).toHaveLength(1);
  });
  it("the same words posted before, or by someone else, do not count", async () => {
    expect((await readBackPost(async () => [mine("1"), theirs], "me", "Ship it Friday", 1)).landed).toBe(false);
    expect(authoredCopies([mine("1"), theirs], "me", "Ship it Friday")).toBe(1);
  });
  it("a read that fails is not known", async () => {
    const r = await readBackPost(async () => { throw new Error("offline"); }, "me", "Ship it Friday", 0);
    expect(r).toEqual({ landed: null, messages: null });
  });
  it("with no known author nothing is matched", async () => {
    expect((await readBackPost(async () => [mine("1")], null, "Ship it Friday", 0)).landed).toBeNull();
  });
});
