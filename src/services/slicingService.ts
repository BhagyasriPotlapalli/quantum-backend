export interface OrderLeg {
  legNumber: number;
  lots: number;
  quantity: number;
}

export interface SlicePlan {
  lotSize: number;
  freezeQuantity: number;
  maxLotsPerOrder: number;
  maxQuantityPerOrder: number;
  totalLots: number;
  totalQuantity: number;
  legs: OrderLeg[];
}

export interface CalculateSlicesInput {
  totalLots: number;
  lotSize: number;
  exchangeFreeze: number;
  brokerLimit?: number | null;
  maxLegs?: number | null;
}

export function calculateSlices(input: CalculateSlicesInput): SlicePlan {
  const { totalLots, lotSize, exchangeFreeze, brokerLimit = null, maxLegs = null } = input;

  if (
    !Number.isInteger(totalLots) ||
    !Number.isInteger(lotSize) ||
    !Number.isInteger(exchangeFreeze) ||
    totalLots <= 0 ||
    lotSize <= 0 ||
    exchangeFreeze <= 0
  ) {
    throw new Error("Lots, lot size, and freeze limit must be positive integers");
  }
  if (brokerLimit !== null && (!Number.isInteger(brokerLimit) || brokerLimit <= 0)) {
    throw new Error("Broker limit must be a positive integer");
  }

  const freeze = brokerLimit !== null ? Math.min(exchangeFreeze, brokerLimit) : exchangeFreeze;
  const maxLots = Math.floor(freeze / lotSize);
  if (maxLots < 1) {
    throw new Error("Freeze limit must accommodate at least one lot");
  }

  const requiredLegs = Math.ceil(totalLots / maxLots);
  if (maxLegs !== null && requiredLegs > maxLegs) {
    throw new Error("Requested split exceeds the configured leg limit");
  }

  const legs: OrderLeg[] = [];
  let remaining = totalLots;
  while (remaining > 0) {
    const lots = Math.min(maxLots, remaining);
    legs.push({ legNumber: legs.length + 1, lots, quantity: lots * lotSize });
    remaining -= lots;
  }

  return {
    lotSize,
    freezeQuantity: freeze,
    maxLotsPerOrder: maxLots,
    maxQuantityPerOrder: maxLots * lotSize,
    totalLots,
    totalQuantity: totalLots * lotSize,
    legs,
  };
}
