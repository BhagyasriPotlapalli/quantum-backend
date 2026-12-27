import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { brokerProviders } from "./brokerProviderModel.js";
import { instruments } from "./instrumentModel.js";

export const brokerInstruments = pgTable(
  "broker_instruments",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    instrumentId: bigint("instrument_id", { mode: "bigint" })
      .notNull()
      .references(() => instruments.id),
    brokerProviderId: bigint("broker_provider_id", { mode: "bigint" })
      .notNull()
      .references(() => brokerProviders.id),
    brokerInstrumentToken: varchar("broker_instrument_token", { length: 100 }).notNull(),
    brokerTradingSymbol: varchar("broker_trading_symbol", { length: 160 }).notNull(),
    brokerExchangeSegment: varchar("broker_exchange_segment", { length: 40 }).notNull(),
    maxLotsPerOrder: integer("max_lots_per_order"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_broker_instrument_active")
      .on(table.brokerProviderId, table.instrumentId)
      .where(sql`${table.isActive} = true`),
    uniqueIndex("uq_broker_token_active")
      .on(table.brokerProviderId, table.brokerExchangeSegment, table.brokerInstrumentToken)
      .where(sql`${table.isActive} = true`),
    index("ix_broker_instruments_instrument").on(table.instrumentId, table.isActive),
  ],
);

export type BrokerInstrument = typeof brokerInstruments.$inferSelect;
export type NewBrokerInstrument = typeof brokerInstruments.$inferInsert;
