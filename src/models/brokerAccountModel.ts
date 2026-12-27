import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { brokerProviders } from "./brokerProviderModel.js";
import { users } from "./userModel.js";

export const brokerAccounts = pgTable(
  "broker_accounts",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: bigint("user_id", { mode: "bigint" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    brokerProviderId: bigint("broker_provider_id", { mode: "bigint" })
      .notNull()
      .references(() => brokerProviders.id),
    accountName: varchar("account_name", { length: 100 }).notNull(),
    brokerClientId: varchar("broker_client_id", { length: 100 }),
    credentialFingerprint: varchar("credential_fingerprint", { length: 64 }),
    credentialsEncrypted: text("credentials_encrypted").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    credentialVersion: integer("credential_version").notNull().default(1),
    sessionGeneration: integer("session_generation").notNull().default(0),
    sessionExpiresAt: timestamp("session_expires_at", { withTimezone: true }),
    lastConnectedAt: timestamp("last_connected_at", { withTimezone: true }),
    lastDisconnectedAt: timestamp("last_disconnected_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_broker_accounts_user_provider_client").on(
      table.userId,
      table.brokerProviderId,
      table.brokerClientId,
    ),
    uniqueIndex("uq_broker_accounts_credential_fingerprint").on(
      table.userId,
      table.brokerProviderId,
      table.credentialFingerprint,
    ),
    // At most one default broker account per user (PostgreSQL partial unique index)
    uniqueIndex("uq_broker_default_user")
      .on(table.userId)
      .where(sql`${table.isDefault} = true`),
    index("ix_broker_accounts_provider").on(table.brokerProviderId),
  ],
);

export type BrokerAccount = typeof brokerAccounts.$inferSelect;
export type NewBrokerAccount = typeof brokerAccounts.$inferInsert;
