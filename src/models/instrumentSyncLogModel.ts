import {
  bigint,
  date,
  index,
  integer,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { brokerProviders } from "./brokerProviderModel.js";

export const instrumentSyncLogs = pgTable(
  "instrument_sync_logs",
  {
    id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
    brokerProviderId: bigint("broker_provider_id", { mode: "bigint" })
      .notNull()
      .references(() => brokerProviders.id),
    syncDate: date("sync_date").notNull(),
    sourceDate: date("source_date"),
    status: varchar("status", { length: 16 }).notNull(),
    totalRecords: integer("total_records").notNull().default(0),
    insertedRecords: integer("inserted_records").notNull().default(0),
    updatedRecords: integer("updated_records").notNull().default(0),
    deactivatedRecords: integer("deactivated_records").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    errorMessage: varchar("error_message", { length: 300 }),
  },
  (table) => [
    index("ix_instrument_sync_provider_date").on(
      table.brokerProviderId,
      table.syncDate,
      table.status,
    ),
  ],
);

export type InstrumentSyncLog = typeof instrumentSyncLogs.$inferSelect;
export type NewInstrumentSyncLog = typeof instrumentSyncLogs.$inferInsert;
