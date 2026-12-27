import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, env } from "../config/db.js";
import { eventPublisher } from "../events/index.js";
import { brokerAccounts } from "../models/brokerAccountModel.js";
import { instruments } from "../models/instrumentModel.js";
import { orderRequests } from "../models/orderRequestModel.js";
import { paperOrders } from "../models/paperOrderModel.js";
import { riskSettings } from "../models/riskSettingsModel.js";
import { AppError, ConflictError, NotFoundError } from "../utils/appError.js";
import { sha256Hex } from "../utils/crypto.js";
import { ok } from "../utils/response.js";
import { calculateSlices } from "./slicingService.js";

export async function calculateOrderSplit(instrumentId: bigint, totalLots: number) {
  const [instrument] = await db
    .select()
    .from(instruments)
    .where(and(eq(instruments.id, instrumentId), eq(instruments.isActive, true)))
    .limit(1);

  if (!instrument) throw new NotFoundError("Active instrument not found");

  const freezeLimit = env.ORDER_EXCHANGE_FREEZE_LIMITS[instrument.underlying.toUpperCase()];
  if (!freezeLimit) {
    throw new AppError(
      `No exchange freeze limit configured for ${instrument.underlying}`,
      400,
      "FREEZE_LIMIT_MISSING",
    );
  }

  let plan;
  try {
    plan = calculateSlices({
      totalLots,
      lotSize: instrument.lotSize,
      exchangeFreeze: freezeLimit,
      maxLegs: env.ORDER_MAX_SLICING_LEGS,
    });
  } catch (err) {
    throw new AppError((err as Error).message, 400, "INVALID_ORDER_SPLIT");
  }

  return {
    symbol: instrument.underlying,
    exchange: instrument.exchange,
    lot_size: plan.lotSize,
    freeze_quantity: plan.freezeQuantity,
    max_lots_per_order: plan.maxLotsPerOrder,
    max_quantity_per_order: plan.maxQuantityPerOrder,
    total_lots: plan.totalLots,
    total_quantity: plan.totalQuantity,
    legs: plan.legs.map((leg) => ({
      leg_number: leg.legNumber,
      lots: leg.lots,
      quantity: leg.quantity,
    })),
  };
}

export async function placeOrderSplit(
  userId: bigint,
  body: {
    client_order_id: string;
    instrument_id: string;
    lots: number;
    limit_price?: number;
    legs: Array<{ leg_number: number; lots: number; quantity: number }>;
  },
) {
  const instrumentId = BigInt(body.instrument_id);
  const requestHash = sha256Hex(JSON.stringify(body));

  const [existingReq] = await db
    .select()
    .from(orderRequests)
    .where(
      and(eq(orderRequests.userId, userId), eq(orderRequests.clientOrderId, body.client_order_id)),
    )
    .limit(1);

  if (existingReq) {
    if (existingReq.requestHash !== requestHash) {
      throw new ConflictError(
        "client_order_id already used with a different request payload",
        "IDEMPOTENCY_CONFLICT",
      );
    }
    if (existingReq.response) {
      return { replayed: true, payload: existingReq.response };
    }
    throw new ConflictError("Order request is already in progress", "ORDER_IN_PROGRESS");
  }

  const [instrument] = await db
    .select()
    .from(instruments)
    .where(and(eq(instruments.id, instrumentId), eq(instruments.isActive, true)))
    .limit(1);

  if (!instrument) throw new NotFoundError("Active instrument not found");

  const [defaultBroker] = await db
    .select({ id: brokerAccounts.id })
    .from(brokerAccounts)
    .where(and(eq(brokerAccounts.userId, userId), eq(brokerAccounts.isDefault, true)))
    .limit(1);

  if (!defaultBroker) {
    throw new AppError(
      "Connect and set a default broker account before placing orders",
      400,
      "DEFAULT_BROKER_REQUIRED",
    );
  }

  const freezeLimit = env.ORDER_EXCHANGE_FREEZE_LIMITS[instrument.underlying.toUpperCase()];
  if (!freezeLimit) {
    throw new AppError(
      `No exchange freeze limit configured for ${instrument.underlying}`,
      400,
      "FREEZE_LIMIT_MISSING",
    );
  }

  const expectedPlan = calculateSlices({
    totalLots: body.lots,
    lotSize: instrument.lotSize,
    exchangeFreeze: freezeLimit,
    maxLegs: env.ORDER_MAX_SLICING_LEGS,
  });

  const submittedMatches =
    expectedPlan.legs.length === body.legs.length &&
    expectedPlan.legs.every(
      (leg, idx) =>
        body.legs[idx]?.leg_number === leg.legNumber &&
        body.legs[idx]?.lots === leg.lots &&
        body.legs[idx]?.quantity === leg.quantity,
    );

  if (!submittedMatches) {
    throw new AppError(
      "Submitted legs do not match current exchange freeze limits",
      400,
      "ORDER_SPLIT_MISMATCH",
    );
  }

  const [risk] = await db
    .select()
    .from(riskSettings)
    .where(and(eq(riskSettings.userId, userId), eq(riskSettings.mode, "PAPER")))
    .limit(1);

  const parentOrderId = randomUUID();
  const childResults: Array<{
    leg_number: number;
    order_id: string;
    lots: number;
    quantity: number;
    state: string;
  }> = [];

  const payload = await db.transaction(async (tx) => {
    await tx.insert(orderRequests).values({
      id: parentOrderId,
      userId,
      clientOrderId: body.client_order_id,
      requestHash,
      status: "IN_PROGRESS",
    });

    for (const leg of expectedPlan.legs) {
      const orderId = randomUUID();
      await tx.insert(paperOrders).values({
        id: orderId,
        parentOrderId,
        userId,
        instrumentId: instrument.id,
        brokerAccountId: defaultBroker.id,
        symbol: instrument.instrumentKey,
        exchange: instrument.exchange,
        expiryDate: instrument.expiryDate,
        state: "PENDING",
        quantity: leg.quantity,
        lotSize: instrument.lotSize,
        limitPrice: body.limit_price ? body.limit_price.toFixed(6) : null,
        stopLoss: risk?.stopLoss ?? "1.0000",
        stopLossLimitGap: risk?.stopLossLimitGap ?? "2.0000",
        trailingPoints: risk?.trailingStopLoss ?? "1.0000",
        manualTrailing: risk?.manualTrailing ?? "1.0000",
        targetEnabled: risk?.targetEnabled ?? false,
        target: risk?.target ?? "1.0000",
      });
      childResults.push({
        leg_number: leg.legNumber,
        order_id: orderId,
        lots: leg.lots,
        quantity: leg.quantity,
        state: "PENDING",
      });
    }

    const envelope = ok("Paper split order placed successfully", {
      parent_order_id: parentOrderId,
      mode: "PAPER",
      symbol: instrument.underlying,
      exchange: instrument.exchange,
      total_lots: expectedPlan.totalLots,
      total_quantity: expectedPlan.totalQuantity,
      legs: childResults,
    });

    await tx
      .update(orderRequests)
      .set({ status: "COMPLETED", response: envelope, updatedAt: new Date() })
      .where(eq(orderRequests.id, parentOrderId));

    return envelope;
  });

  await eventPublisher
    .publishOrderEvent({
      eventType: "ORDER_SPLIT_PLACED",
      parentOrderId,
      userId: userId.toString(),
      brokerAccountId: defaultBroker.id.toString(),
      symbol: instrument.underlying,
      exchange: instrument.exchange,
      lots: expectedPlan.totalLots,
      quantity: expectedPlan.totalQuantity,
      timestamp: new Date().toISOString(),
      payload: { legs: childResults.length },
    })
    .catch(() => {});

  return { replayed: false, payload };
}
