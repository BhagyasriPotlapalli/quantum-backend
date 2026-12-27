import { describe, expect, it } from "vitest";
import { impliedVolatility, normalCdf } from "../src/services/volatilityService.js";

describe("volatility / Black-Scholes IV", () => {
  it("computes standard normal CDF accurately at key points", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
  });

  it("recovers annualized IV in percentage points for a valid call option", () => {
    // At-the-money call with known ~20% IV approximation
    const iv = impliedVolatility({
      premium: 400,
      spot: 24000,
      strike: 24000,
      years: 30 / 365,
      rate: 0.1,
      optionType: "CE",
    });
    expect(iv).not.toBeNull();
    expect(iv!).toBeGreaterThan(5);
    expect(iv!).toBeLessThan(35);
  });

  it("returns null for out-of-bounds / arbitrage-violating premiums", () => {
    expect(
      impliedVolatility({
        premium: 1,
        spot: 25000,
        strike: 24000,
        years: 30 / 365,
        rate: 0.1,
        optionType: "CE",
      }),
    ).toBeNull();

    expect(
      impliedVolatility({
        premium: -5,
        spot: 24000,
        strike: 24000,
        years: 30 / 365,
        rate: 0.1,
        optionType: "PE",
      }),
    ).toBeNull();
  });
});
