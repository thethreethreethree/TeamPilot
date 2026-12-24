import { describe, it, expect } from "vitest";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";

/**
 * A finance banner says "Could not load X" once, ends in one full stop, and keeps every reason that says something the
 * banner doesn't — above all which read failed on a page that reads several lists (cross-examination 2026-12-24).
 * The route strings below are the ones the finance routes send.
 */
describe("loadErrorSuffix — a route that restates the banner's own subject adds nothing", () => {
  it.each([
    ["Could not load inventory.", "inventory"],
    ["Could not load cards.", "your cards"],
    ["Could not load payment schedules.", "scheduled payments"],
    ["Could not load the collections worklist.", "the collections worklist"],
    ["Could not load opening balances.", "opening balances"],
    ["Could not load payroll runs.", "payroll"],
    ["Could not load the asset register.", "the asset register"],
    ["Could not compute unit economics.", "unit economics"],
    ["Could not compute cost per outcome.", "cost per outcome"],
    ["Could not load segment profitability.", "segment profitability"],
    ["Could not load reports.", "reports"],
    ["Could not load the 1099 worksheet.", "the 1099 worksheet"],
    ["Could not load.", "unit economics"],
    ["  Couldn't load inventory..  ", "inventory"],
  ])("%s under %s", (error, subject) => {
    expect(loadErrorSuffix(error, subject)).toBe("");
  });

  it("nothing to say is nothing", () => {
    expect(loadErrorSuffix("", "x")).toBe("");
    expect(loadErrorSuffix(null, "x")).toBe("");
    expect(loadErrorSuffix(undefined, "x")).toBe("");
  });
});

describe("loadErrorSuffix — a reason the banner doesn't say is kept", () => {
  it("the failing read on a page that reads several lists names itself", () => {
    expect(loadErrorSuffix("Couldn't load the accounting periods.", "payroll")).toBe(": Couldn't load the accounting periods");
    expect(loadErrorSuffix("Couldn't load the accounting periods.", "the asset register")).toBe(": Couldn't load the accounting periods");
    expect(loadErrorSuffix("Could not load finance roles.", "your controls")).toBe(": Could not load finance roles");
    expect(loadErrorSuffix("Could not load rates.", "your controls")).toBe(": Could not load rates");
    expect(loadErrorSuffix("Could not load the Chart of Accounts.", "opening balances")).toBe(": Could not load the Chart of Accounts");
    expect(loadErrorSuffix("Could not load this right now.", "opening balances")).toBe(": Could not load this right now");
    expect(loadErrorSuffix("Could not compute break-even.", "unit economics")).toBe(": Could not compute break-even");
  });

  it("a reason written without a colon is not eaten", () => {
    expect(loadErrorSuffix("Could not load vendors because your role lacks finance access.", "the 1099 worksheet")).toBe(
      ": Could not load vendors because your role lacks finance access",
    );
  });

  it("after the banner's own sentence and a colon, the rest is the reason", () => {
    expect(loadErrorSuffix("Could not load the 1099 worksheet: Invalid year.", "the 1099 worksheet")).toBe(": Invalid year");
    expect(loadErrorSuffix("Could not load the 1099 worksheet:", "the 1099 worksheet")).toBe("");
  });

  it("a reason of its own keeps its words, without its full stop", () => {
    expect(loadErrorSuffix("Invalid year.", "the 1099 worksheet")).toBe(": Invalid year");
    expect(loadErrorSuffix("Not authenticated.", "inventory")).toBe(": Not authenticated");
    expect(loadErrorSuffix("Request failed (502)", "payroll")).toBe(": Request failed (502)");
  });

  it("does not eat a longer word or a second sentence", () => {
    expect(loadErrorSuffix("Could not loading x", "x")).toBe(": Could not loading x");
    expect(loadErrorSuffix("Could not load KPIs. Try again.", "KPIs")).toBe(": Could not load KPIs. Try again");
  });
});

describe("the forecast route's own sentence", () => {
  it("drops the restated sentence and its right now, and keeps the advice after the dash", () => {
    expect(loadErrorSuffix("Couldn't compute the forecast right now \u2014 please try again in a moment.", "the forecast")).toBe(": please try again in a moment");
  });
  it("keeps a different subject whole even with a dash in it", () => {
    expect(loadErrorSuffix("Couldn't load the bank feed \u2014 try later.", "the forecast")).toBe(": Couldn't load the bank feed \u2014 try later");
  });
});

describe("the kept-figures clause", () => {
  const KEPT = "What is shown is from the last load and may be out of date";
  it("is judged apart from the reason, then put back", () => {
    expect(loadErrorSuffix(`Could not load inventory. ${KEPT}`, "inventory")).toBe(`. ${KEPT}`);
    expect(loadErrorSuffix(`You do not have access to this. ${KEPT}`, "payroll")).toBe(`: You do not have access to this. ${KEPT}`);
    expect(loadErrorSuffix(`the last refresh did not finish. ${KEPT}`, "payroll")).toBe(`: the last refresh did not finish. ${KEPT}`);
  });
  it("without the clause nothing changes", () => {
    expect(loadErrorSuffix("You do not have access to this.", "payroll")).toBe(": You do not have access to this");
  });
});
