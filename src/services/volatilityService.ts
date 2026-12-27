const SQRT_TWO = Math.SQRT2;

export function erf(x: number): number {
  const sign = x >= 0 ? 1 : -1;
  const absX = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * absX);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-absX * absX);
  return sign * y;
}

export function normalCdf(value: number): number {
  return (1 + erf(value / SQRT_TWO)) / 2;
}

export interface ImpliedVolatilityInput {
  premium: number;
  spot: number;
  strike: number;
  years: number;
  rate: number;
  optionType: "CE" | "PE";
}

export function impliedVolatility(input: ImpliedVolatilityInput): number | null {
  const { premium, spot, strike, years, rate, optionType } = input;
  if (
    !Number.isFinite(premium) ||
    !Number.isFinite(spot) ||
    !Number.isFinite(strike) ||
    !Number.isFinite(years) ||
    !Number.isFinite(rate) ||
    premium <= 0 ||
    spot <= 0 ||
    strike <= 0 ||
    years <= 0
  ) {
    return null;
  }

  const discountedStrike = strike * Math.exp(-rate * years);
  const isCall = optionType === "CE";
  const lower = Math.max(0, isCall ? spot - discountedStrike : discountedStrike - spot);
  const upper = isCall ? spot : discountedStrike;
  if (!(premium > lower && premium < upper)) {
    return null;
  }

  const term = Math.sqrt(years);
  const moneyness = Math.log(spot / strike) + rate * years;

  const price = (sigma: number): number => {
    const width = sigma * term;
    const d1 = moneyness / width + width / 2;
    const d2 = d1 - width;
    if (isCall) {
      return spot * normalCdf(d1) - discountedStrike * normalCdf(d2);
    }
    return discountedStrike * normalCdf(-d2) - spot * normalCdf(-d1);
  };

  let low = 0.0;
  let high = 10.0;
  if (price(high) < premium) {
    return null;
  }
  for (let i = 0; i < 30; i += 1) {
    const middle = (low + high) / 2;
    if (price(middle) < premium) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return Math.round((low + high) * 50 * 10_000) / 10_000;
}
