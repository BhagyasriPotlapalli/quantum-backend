import { afterAll, describe, expect, it, vi } from "vitest";
import * as dbConfig from "../src/config/db.js";
import * as redisConfig from "../src/config/redis.js";
import { createApp } from "../src/app.js";
import { OptionChainStore } from "../src/services/optionChainService.js";

describe("Fastify app health, readiness & route mounts", () => {
  let closeApp: (() => Promise<void>) | undefined;

  afterAll(async () => {
    if (closeApp) await closeApp();
    vi.restoreAllMocks();
  });

  it("returns 200 on /api/health, 503 on /api/ready, and protects prefixed routes", async () => {
    vi.spyOn(dbConfig, "pingDatabase").mockResolvedValue(false);
    vi.spyOn(redisConfig, "pingRedis").mockResolvedValue(false);
    vi.spyOn(dbConfig, "closeDatabase").mockResolvedValue();
    vi.spyOn(redisConfig, "closeRedis").mockResolvedValue();

    const app = await createApp();
    closeApp = () => app.close();

    const healthRes = await app.inject({ method: "GET", url: "/api/health" });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toMatchObject({
      success: true,
      data: {
        runtime: "node-fastify-ts",
        eventBus: "redis",
        status: "healthy",
      },
    });

    const readyRes = await app.inject({ method: "GET", url: "/api/ready" });
    expect(readyRes.statusCode).toBe(503);
    expect(readyRes.json()).toMatchObject({
      success: false,
      data: {
        database: "disconnected",
        redis: "disconnected",
        status: "not_ready",
      },
    });

    // Confirm easy-transfer-style prefixed routes are mounted and protected
    expect((await app.inject({ method: "GET", url: "/api/users" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/users/profile" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/wallet" })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/api/orders/split/calculate" })).statusCode,
    ).toBe(401);
  });

  it("tracks option-chain deltas in memory and clears after drain", () => {
    const store = new OptionChainStore();
    store.upsert({
      marketId: "NIFTY:2026-12-31:24000:CE",
      symbol: "NIFTY",
      expiry: "2026-12-31",
      strike: "24000",
      optionType: "CE",
      ltp: 152.5,
      broker: "kotak",
      receivedAt: new Date().toISOString(),
    });
    expect(store.snapshot("NIFTY", "2026-12-31")).toHaveLength(1);
    const dirty = store.drainDirty();
    expect(dirty.get("NIFTY:2026-12-31")).toHaveLength(1);
    expect(store.drainDirty().size).toBe(0);
  });
});
