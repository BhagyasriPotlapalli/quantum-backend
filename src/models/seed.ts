import { closeDatabase, db, env } from "../config/db.js";
import { brokerProviders } from "./brokerProviderModel.js";

const DEFAULT_BROKERS = [
  { code: "kotak", name: "Kotak Neo", isEnabled: true },
  { code: "dhan", name: "DhanHQ", isEnabled: true },
  { code: "zerodha", name: "Zerodha Kite", isEnabled: true },
  { code: "ashlar", name: "Ashlar Securities", isEnabled: true },
] as const;

async function main(): Promise<void> {
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to seed broker providers");
  }
  try {
    for (const broker of DEFAULT_BROKERS) {
      await db
        .insert(brokerProviders)
        .values({ code: broker.code, name: broker.name, isEnabled: broker.isEnabled })
        .onConflictDoNothing({ target: brokerProviders.code });
    }
    console.log(`Seeded ${DEFAULT_BROKERS.length} broker providers (idempotent).`);
  } finally {
    await closeDatabase();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
