import { and, asc, eq } from "drizzle-orm";
import { db, env } from "../config/db.js";
import { RedisKeys } from "../config/keys.js";
import { redisClient } from "../config/redis.js";
import { brokerInstruments } from "../models/brokerInstrumentModel.js";
import { brokerProviders } from "../models/brokerProviderModel.js";
import { instruments } from "../models/instrumentModel.js";

export async function getExpiries(broker: string, rawSymbol: string) {
  const symbol = rawSymbol.toUpperCase();
  const cacheKey = RedisKeys.instrumentExpiries(broker, symbol);

  if (redisClient.status === "ready") {
    const cached = await redisClient.get(cacheKey).catch(() => null);
    if (cached) {
      return { fromCache: true, symbol, broker, expiries: JSON.parse(cached) as string[] };
    }
  }

  const rows = await db
    .selectDistinct({ expiryDate: instruments.expiryDate })
    .from(instruments)
    .innerJoin(brokerInstruments, eq(brokerInstruments.instrumentId, instruments.id))
    .innerJoin(brokerProviders, eq(brokerProviders.id, brokerInstruments.brokerProviderId))
    .where(
      and(
        eq(brokerProviders.code, broker),
        eq(instruments.underlying, symbol),
        eq(instruments.isActive, true),
        eq(brokerInstruments.isActive, true),
      ),
    )
    .orderBy(asc(instruments.expiryDate));

  const expiries = rows.map((row) => row.expiryDate);

  if (redisClient.status === "ready" && expiries.length > 0) {
    await redisClient
      .set(cacheKey, JSON.stringify(expiries), "EX", env.REDIS_DEFAULT_TTL_SECONDS)
      .catch(() => {});
  }

  return { fromCache: false, symbol, broker, expiries };
}

export async function getStrikes(broker: string, rawSymbol: string, expiry: string) {
  const symbol = rawSymbol.toUpperCase();
  const cacheKey = RedisKeys.instrumentStrikes(broker, symbol, expiry);

  if (redisClient.status === "ready") {
    const cached = await redisClient.get(cacheKey).catch(() => null);
    if (cached) {
      return { fromCache: true, symbol, expiry, broker, strikes: JSON.parse(cached) };
    }
  }

  const rows = await db
    .select({
      id: instruments.id,
      instrumentKey: instruments.instrumentKey,
      strikePrice: instruments.strikePrice,
      optionType: instruments.optionType,
      lotSize: instruments.lotSize,
      tickSize: instruments.tickSize,
      exchange: instruments.exchange,
      brokerToken: brokerInstruments.brokerInstrumentToken,
      tradingSymbol: brokerInstruments.brokerTradingSymbol,
    })
    .from(instruments)
    .innerJoin(brokerInstruments, eq(brokerInstruments.instrumentId, instruments.id))
    .innerJoin(brokerProviders, eq(brokerProviders.id, brokerInstruments.brokerProviderId))
    .where(
      and(
        eq(brokerProviders.code, broker),
        eq(instruments.underlying, symbol),
        eq(instruments.expiryDate, expiry),
        eq(instruments.isActive, true),
        eq(brokerInstruments.isActive, true),
      ),
    )
    .orderBy(asc(instruments.strikePrice), asc(instruments.optionType));

  const strikes = rows.map((row) => ({
    id: row.id.toString(),
    instrument_key: row.instrumentKey,
    strike_price: row.strikePrice,
    option_type: row.optionType,
    lot_size: row.lotSize,
    tick_size: row.tickSize,
    exchange: row.exchange,
    broker_token: row.brokerToken,
    trading_symbol: row.tradingSymbol,
  }));

  if (redisClient.status === "ready" && strikes.length > 0) {
    await redisClient
      .set(cacheKey, JSON.stringify(strikes), "EX", env.REDIS_DEFAULT_TTL_SECONDS)
      .catch(() => {});
  }

  return { fromCache: false, symbol, expiry, broker, strikes };
}
