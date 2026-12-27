import type { Redis } from "ioredis";
import { RedisKeys } from "../config/keys.js";
import type { EventPublisher, MarketTickEvent, OrderDomainEvent } from "./publisher.js";

const STREAM_MAX_LEN = 10_000;

export class RedisEventPublisher implements EventPublisher {
  public readonly transport = "redis" as const;

  constructor(private readonly redis: Redis) {}

  async publishMarketTick(event: MarketTickEvent): Promise<void> {
    if (this.redis.status !== "ready") return;
    const serialized = JSON.stringify(event);
    const channel = RedisKeys.marketTickChannel(event.symbol, event.expiry);
    const pipeline = this.redis.pipeline();
    pipeline.publish(channel, serialized);
    pipeline.xadd(
      RedisKeys.marketTickStream,
      "MAXLEN",
      "~",
      STREAM_MAX_LEN,
      "*",
      "data",
      serialized,
    );
    await pipeline.exec();
  }

  async publishOrderEvent(event: OrderDomainEvent): Promise<void> {
    if (this.redis.status !== "ready") return;
    await this.redis.xadd(
      RedisKeys.orderEventStream,
      "MAXLEN",
      "~",
      STREAM_MAX_LEN,
      "*",
      "type",
      event.eventType,
      "data",
      JSON.stringify(event),
    );
  }

  async close(): Promise<void> {}
}
