import { desc, eq } from "drizzle-orm";
import { db, env } from "../config/db.js";
import { paperWallets } from "../models/paperWalletModel.js";
import { paperWalletTransactions } from "../models/paperWalletTransactionModel.js";

export async function getWallet(userId: bigint) {
  let [wallet] = await db
    .select()
    .from(paperWallets)
    .where(eq(paperWallets.userId, userId))
    .limit(1);

  if (!wallet) {
    [wallet] = await db
      .insert(paperWallets)
      .values({
        userId,
        availableBalance: env.PAPER_WALLET_INITIAL_BALANCE,
        reservedBalance: "0.00",
      })
      .returning();
  }

  const transactions = await db
    .select()
    .from(paperWalletTransactions)
    .where(eq(paperWalletTransactions.walletId, wallet!.id))
    .orderBy(desc(paperWalletTransactions.createdAt))
    .limit(25);

  return {
    id: wallet!.id.toString(),
    available_balance: wallet!.availableBalance,
    reserved_balance: wallet!.reservedBalance,
    transactions: transactions.map((tx) => ({
      id: tx.id.toString(),
      reference: tx.reference,
      kind: tx.kind,
      reserved_amount: tx.reservedAmount,
      settled_amount: tx.settledAmount,
      created_at: tx.createdAt.toISOString(),
      settled_at: tx.settledAt?.toISOString() ?? null,
      released_at: tx.releasedAt?.toISOString() ?? null,
    })),
  };
}
