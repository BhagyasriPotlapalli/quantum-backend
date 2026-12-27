import { env } from "../config/db.js";
import { redisClient } from "../config/redis.js";
import { createDefaultBrokerRegistry } from "../integrations/brokers/registry.js";
import { KafkaEventPublisher } from "./kafkaPublisher.js";
import type { EventPublisher } from "./publisher.js";
import { RedisEventPublisher } from "./redisPublisher.js";

function buildEventPublisher(): EventPublisher {
  if (env.EVENT_BUS === "kafka") {
    const brokers = env.KAFKA_BROKERS.split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return new KafkaEventPublisher({ brokers, clientId: env.KAFKA_CLIENT_ID });
  }
  return new RedisEventPublisher(redisClient);
}

export const eventPublisher: EventPublisher = buildEventPublisher();
export const brokerRegistry = createDefaultBrokerRegistry();

export type { EventPublisher, MarketTickEvent, OrderDomainEvent } from "./publisher.js";
