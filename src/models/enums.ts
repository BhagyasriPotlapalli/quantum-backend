import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["customer", "admin"]);
export const riskModeEnum = pgEnum("risk_mode", ["PAPER", "LIVE"]);
export const requestStatusEnum = pgEnum("request_status", [
  "IN_PROGRESS",
  "COMPLETED",
  "UNAVAILABLE",
]);
export const paperOrderStateEnum = pgEnum("paper_order_state", [
  "PENDING",
  "OPEN",
  "CLOSED",
  "CANCELLED",
]);
export const walletTransactionKindEnum = pgEnum("wallet_transaction_kind", ["BUY", "EXIT"]);
