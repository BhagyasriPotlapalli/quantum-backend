import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { paperOrderStateEnum } from "./enums.js";
import { orderRequests } from "./orderRequestModel.js";
import { users } from "./userModel.js";

export const paperOrders = pgTable(
  "paper_orders",
  {
    id: uuid("id").primaryKey(),
    parentOrderId: uuid("parent_order_id").references(() => orderRequests.id, {
      onDelete: "set null",
    }),
    userId: bigint("user_id", { mode: "bigint" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    instrumentId: bigint("instrument_id", { mode: "bigint" }).notNull(),
    brokerAccountId: bigint("broker_account_id", { mode: "bigint" }).notNull(),
    symbol: varchar("symbol", { length: 160 }).notNull(),
    exchange: varchar("exchange", { length: 12 }).notNull(),
    expiryDate: date("expiry_date").notNull(),
    state: paperOrderStateEnum("state").notNull(),
    quantity: integer("quantity").notNull(),
    lotSize: integer("lot_size").notNull(),
    limitPrice: numeric("limit_price", { precision: 18, scale: 6 }),
    entryPrice: numeric("entry_price", { precision: 18, scale: 6 }),
    entryAmount: numeric("entry_amount", { precision: 18, scale: 2 }),
    stopLoss: numeric("stop_loss", { precision: 12, scale: 4 }).notNull(),
    stopLossLimitGap: numeric("stop_loss_limit_gap", { precision: 12, scale: 4 }).notNull(),
    trailingPoints: numeric("trailing_points", { precision: 12, scale: 4 }).notNull(),
    manualTrailing: numeric("manual_trailing", { precision: 12, scale: 4 }).notNull(),
    targetEnabled: boolean("target_enabled").notNull(),
    target: numeric("target", { precision: 12, scale: 4 }).notNull(),
    stopPrice: numeric("stop_price", { precision: 18, scale: 6 }),
    stopTriggered: boolean("stop_triggered").notNull().default(false),
    highPrice: numeric("high_price", { precision: 18, scale: 6 }),
    exitPrice: numeric("exit_price", { precision: 18, scale: 6 }),
    exitAmount: numeric("exit_amount", { precision: 18, scale: 2 }),
    exitReason: varchar("exit_reason", { length: 32 }),
    lastTickGeneration: bigint("last_tick_generation", { mode: "bigint" }),
    lastTickSequence: bigint("last_tick_sequence", { mode: "bigint" }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("ix_paper_orders_user_state").on(table.userId, table.state),
    index("ix_paper_orders_state").on(table.state),
    index("ix_paper_orders_parent").on(table.parentOrderId),
    check("ck_paper_orders_positive_qty", sql`${table.quantity} > 0 AND ${table.lotSize} > 0`),
  ],
);

export type PaperOrder = typeof paperOrders.$inferSelect;
export type NewPaperOrder = typeof paperOrders.$inferInsert;
