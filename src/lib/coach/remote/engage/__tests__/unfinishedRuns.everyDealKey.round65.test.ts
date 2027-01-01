import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { dealOfKey } from "../unfinishedRuns";
import { callLinkedFireKey, contactAddedFireKey, dealCreatedFireKey } from "../agents";
import { atRiskFireKey, closeFireKey, nextCallFireKey, quietFireKey } from "../../revenue/daily";

/**
 * Supervisor round 65: an at-risk run cut off before its result was saved showed no link to its deal, because "atrisk"
 * was missing from the keys that name a deal. Every fire key built around a deal gives that deal back.
 */
const D = "5c1f3a8e-0b7d-4c2e-9a61-2f4e8d0c7b19";
describe("every deal fire key names its deal", () => {
  it.each([
    ["call", callLinkedFireKey(D, "9b2e1c44-3f1a-4d7e-8c55-0a6b2d9e4f31")],
    ["created", dealCreatedFireKey(D)],
    ["contact", contactAddedFireKey(D, "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d")],
    ["close", closeFireKey(D, "2027-01-20", 7)],
    ["quiet", quietFireKey(D, "2026-12-20")],
    ["atrisk", atRiskFireKey(D, "2026-12-31")],
    ["nextcall", nextCallFireKey(D, "2027-01-05")],
  ])("%s", (_k, key) => {
    expect(dealOfKey(key)).toBe(D);
  });
});
