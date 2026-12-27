import { env, pingDatabase } from "../config/db.js";
import { pingRedis } from "../config/redis.js";
import { eventPublisher } from "../events/index.js";

export function getHealthStatus() {
  return {
    application: env.APP_NAME,
    version: env.APP_VERSION,
    runtime: "node-fastify-ts",
    eventBus: eventPublisher.transport,
    status: "healthy" as const,
  };
}

export async function getReadinessStatus() {
  const [dbOk, redisOk] = await Promise.all([
    pingDatabase(env.DB_CONNECT_TIMEOUT_MS),
    pingRedis(env.REDIS_CONNECT_TIMEOUT_MS),
  ]);
  const ready = dbOk && redisOk;
  return {
    ready,
    data: {
      database: dbOk ? "connected" : "disconnected",
      redis: redisOk ? "connected" : "disconnected",
      status: ready ? "ready" : "not_ready",
    },
  };
}
