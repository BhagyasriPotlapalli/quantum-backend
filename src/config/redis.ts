import { Redis } from "ioredis";
import { env } from "./db.js";

const options = {
  lazyConnect: true,
  enableReadyCheck: true,
  maxRetriesPerRequest: 2,
  connectTimeout: env.REDIS_CONNECT_TIMEOUT_MS,
  commandTimeout: env.REDIS_CONNECT_TIMEOUT_MS,
  retryStrategy: (times: number) => Math.min(times * 100, 2000),
};

export const redisClient = new Redis(env.REDIS_URL, options);
export const redisSubscriber = new Redis(env.REDIS_URL, options);

redisClient.on("error", () => {});
redisSubscriber.on("error", () => {});

export async function pingRedis(timeoutMs = env.REDIS_CONNECT_TIMEOUT_MS): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Redis ping timeout")), timeoutMs);
    });
    if (redisClient.status === "wait") {
      await Promise.race([redisClient.connect(), timeout]);
    }
    const reply = await Promise.race([redisClient.ping(), timeout]);
    return reply === "PONG";
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function closeRedis(): Promise<void> {
  await Promise.allSettled([
    redisClient.status === "wait" ? Promise.resolve() : redisClient.quit(),
    redisSubscriber.status === "wait" ? Promise.resolve() : redisSubscriber.quit(),
  ]);
}
