import {
  bigint,
  boolean,
  date,
  index,
  integer,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const instruments = pgTable(
  "instruments",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    instrumentKey: varchar("instrument_key", { length: 160 }).notNull(),
    exchange: varchar("exchange", { length: 12 }).notNull(),
    segment: varchar("segment", { length: 20 }).notNull(),
    underlying: varchar("underlying", { length: 40 }).notNull(),
    instrumentType: varchar("instrument_type", { length: 20 }).notNull(),
    expiryDate: date("expiry_date").notNull(),
    strikePrice: numeric("strike_price", { precision: 18, scale: 6 }).notNull(),
    optionType: varchar("option_type", { length: 2 }).notNull(),
    lotSize: integer("lot_size").notNull(),
    tickSize: numeric("tick_size", { precision: 18, scale: 6 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_instruments_key").on(table.instrumentKey),
    index("ix_instruments_catalog").on(
      table.isActive,
      table.underlying,
      table.expiryDate,
      table.strikePrice,
    ),
  ],
);

export type Instrument = typeof instruments.$inferSelect;
export type NewInstrument = typeof instruments.$inferInsert;
