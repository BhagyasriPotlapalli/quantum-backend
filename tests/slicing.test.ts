import { describe, expect, it } from "vitest";
import { calculateSlices } from "../src/services/slicingService.js";

describe("calculateSlices", () => {
  it("splits 60 NIFTY lots with lot size 65 and freeze limit 1800 into 27, 27, 6", () => {
    const plan = calculateSlices({
      totalLots: 60,
      lotSize: 65,
      exchangeFreeze: 1800,
    });

    expect(plan.maxLotsPerOrder).toBe(27);
    expect(plan.maxQuantityPerOrder).toBe(1755);
    expect(plan.totalLots).toBe(60);
    expect(plan.totalQuantity).toBe(3900);
    expect(plan.legs).toEqual([
      { legNumber: 1, lots: 27, quantity: 1755 },
      { legNumber: 2, lots: 27, quantity: 1755 },
      { legNumber: 3, lots: 6, quantity: 390 },
    ]);
  });

  it("applies lower broker limit when supplied", () => {
    const plan = calculateSlices({
      totalLots: 25,
      lotSize: 50,
      exchangeFreeze: 1800,
      brokerLimit: 500,
    });
    expect(plan.freezeQuantity).toBe(500);
    expect(plan.maxLotsPerOrder).toBe(10);
    expect(plan.legs.length).toBe(3);
  });

  it("rejects splits exceeding maxLegs", () => {
    expect(() =>
      calculateSlices({
        totalLots: 100,
        lotSize: 65,
        exchangeFreeze: 1800,
        maxLegs: 2,
      }),
    ).toThrow(/leg limit/i);
  });
});
