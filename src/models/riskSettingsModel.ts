import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  integer,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { riskModeEnum } from "./enums.js";
import { users } from "./userModel.js";

export const riskSettings = pgTable(
  "risk_settings",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: bigint("user_id", { mode: "bigint" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: riskModeEnum("mode").notNull(),
    lots: integer("lots").notNull().default(1),
    stopLoss: numeric("stop_loss", { precision: 12, scale: 4 }).notNull().default("1.0000"),
    stopLossLimitGap: numeric("stop_loss_limit_gap", { precision: 12, scale: 4 })
      .notNull()
      .default("2.0000"),
    trailingStopLoss: numeric("trailing_stop_loss", { precision: 12, scale: 4 })
      .notNull()
      .default("1.0000"),
    manualTrailing: numeric("manual_trailing", { precision: 12, scale: 4 })
      .notNull()
      .default("1.0000"),
    targetEnabled: boolean("target_enabled").notNull().default(false),
    target: numeric("target", { precision: 12, scale: 4 }).notNull().default("1.0000"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_risk_settings_user_mode").on(table.userId, table.mode),
    check(
      "ck_risk_positive_limits",
      sql`${table.lots} > 0 AND ${table.stopLoss} > 0 AND ${table.trailingStopLoss} >= 0 AND ${table.stopLossLimitGap} >= 0 AND ${table.manualTrailing} > 0`,
    ),
    check(
      "ck_risk_valid_target",
      sql`${table.target} >= 0 AND (NOT ${table.targetEnabled} OR ${table.target} > 0)`,
    ),
  ],
);

export type RiskSetting = typeof riskSettings.$inferSelect;
export type NewRiskSetting = typeof riskSettings.$inferInsert;
