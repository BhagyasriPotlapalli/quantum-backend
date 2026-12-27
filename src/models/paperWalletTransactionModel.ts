import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  numeric,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { walletTransactionKindEnum } from "./enums.js";
import { paperWallets } from "./paperWalletModel.js";

export const paperWalletTransactions = pgTable(
  "paper_wallet_transactions",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    walletId: bigint("wallet_id", { mode: "bigint" })
      .notNull()
      .references(() => paperWallets.id, { onDelete: "cascade" }),
    reference: varchar("reference", { length: 128 }).notNull(),
    kind: walletTransactionKindEnum("kind").notNull(),
    reservedAmount: numeric("reserved_amount", { precision: 18, scale: 2 }),
    settledAmount: numeric("settled_amount", { precision: 18, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_paper_wallet_operation").on(table.walletId, table.reference, table.kind),
    check(
      "ck_wallet_tx_positive_reservation",
      sql`${table.reservedAmount} IS NULL OR ${table.reservedAmount} > 0`,
    ),
    check(
      "ck_wallet_tx_nonnegative_settlement",
      sql`${table.settledAmount} IS NULL OR ${table.settledAmount} >= 0`,
    ),
  ],
);

export type PaperWalletTransaction = typeof paperWalletTransactions.$inferSelect;
export type NewPaperWalletTransaction = typeof paperWalletTransactions.$inferInsert;
