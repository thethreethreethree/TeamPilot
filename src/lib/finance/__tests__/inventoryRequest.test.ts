import { describe, it, expect } from "vitest";
import { inventoryRequestBody } from "../inventoryRequest";

describe("inventoryRequestBody", () => {
  it("create sends sku and name only, with or without an open period", () => {
    expect(inventoryRequestBody({ action: "create", sku: "A1", name: "Blue" }, "p1")).toEqual({ body: { action: "create", sku: "A1", name: "Blue" } });
    expect(inventoryRequestBody({ action: "create", sku: "A1", name: "Blue" }, null)).toEqual({ body: { action: "create", sku: "A1", name: "Blue" } });
  });
  it("a posting action carries the open period", () => {
    expect(inventoryRequestBody({ action: "sell", itemId: "i", qty: 2 }, "p1")).toEqual({ body: { action: "sell", itemId: "i", qty: 2, periodId: "p1" } });
  });
  it("a posting action with no open period is held back", () => {
    expect(inventoryRequestBody({ action: "receive", itemId: "i", qty: 1, unitCost: 3 }, null)).toEqual({ needsPeriod: true });
    expect(inventoryRequestBody({ action: "adjust", itemId: "i", qtyDelta: -1, reason: "damaged" }, null)).toEqual({ needsPeriod: true });
  });
});
