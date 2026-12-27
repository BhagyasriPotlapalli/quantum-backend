import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { users } from "./userModel.js";

export const paperWallets = pgTable(
  "paper_wallets",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: bigint("user_id", { mode: "bigint" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    availableBalance: numeric("available_balance", { precision: 18, scale: 2 }).notNull(),
    reservedBalance: numeric("reserved_balance", { precision: 18, scale: 2 })
      .notNull()
      .default("0.00"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_paper_wallets_user").on(table.userId),
    check(
      "ck_paper_wallets_nonnegative",
      sql`${table.availableBalance} >= 0 AND ${table.reservedBalance} >= 0`,
    ),
  ],
);

export type PaperWallet = typeof paperWallets.$inferSelect;
export type NewPaperWallet = typeof paperWallets.$inferInsert;
