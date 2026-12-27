import createApp from "./app.js";
import { env, pingDatabase } from "./config/db.js";
import { pingRedis } from "./config/redis.js";

async function start(): Promise<void> {
  const app = await createApp();

  const [dbOk, redisOk] = await Promise.all([
    pingDatabase(env.DB_CONNECT_TIMEOUT_MS),
    pingRedis(env.REDIS_CONNECT_TIMEOUT_MS),
  ]);
  app.log.info(
    `PostgreSQL: ${dbOk ? "connected" : "disconnected"} | Redis: ${redisOk ? "connected" : "disconnected"}`,
  );

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down gracefully");
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, "Error during shutdown");
      process.exit(1);
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host: env.APP_HOST, port: env.APP_PORT });
  app.log.info(
    `Server running on http://${env.APP_HOST}:${env.APP_PORT} (WS: /ws/market, EventBus: ${env.EVENT_BUS})`,
  );
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
