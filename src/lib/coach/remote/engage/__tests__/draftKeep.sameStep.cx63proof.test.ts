// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { keepDraft, readKeptDraft, stepSignature } from "../draftKeep";

afterEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
const base = { draft: "Paid draft for “Follow-up|2”", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "" };

describe("cx63: draftKeep's old-format tolerance", () => {
  it("F6: a draft kept (current format) for a step titled “Follow-up|2” is not read back for the step renamed “Follow-up”", () => {
    const old = stepSignature({ kind: "email", title: "Follow-up|2" });
    keepDraft("e1:0", { ...base, step: old });
    const now = stepSignature({ kind: "email", title: "Follow-up" });
    expect(old).not.toBe(now);
    expect(readKeptDraft("e1:0", Date.now(), now)).toBeNull();
  });
});
