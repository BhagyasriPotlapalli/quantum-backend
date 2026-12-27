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

  const port = Number(process.env.PORT) || env.APP_PORT;
  // Render (and other PaaS hosts) require binding to 0.0.0.0, never 127.0.0.1
  const host =
    (process.env.RENDER || process.env.PORT) && env.APP_HOST === "127.0.0.1"
      ? "0.0.0.0"
      : env.APP_HOST;

  await app.listen({ host, port });
  app.log.info(
    `Server running on http://${host}:${port} (WS: /ws/market, EventBus: ${env.EVENT_BUS})`,
  );
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
