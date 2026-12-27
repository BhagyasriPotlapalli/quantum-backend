import type { EventPublisher, MarketTickEvent, OrderDomainEvent } from "./publisher.js";

export interface KafkaPublisherConfig {
  brokers: string[];
  clientId: string;
}

export class KafkaEventPublisher implements EventPublisher {
  public readonly transport = "kafka" as const;

  constructor(private readonly config: KafkaPublisherConfig) {
    if (this.config.brokers.length === 0) {
      throw new Error("KAFKA_BROKERS must be configured when EVENT_BUS=kafka");
    }
  }

  async publishMarketTick(_event: MarketTickEvent): Promise<void> {
    throw new Error("Kafka producer is not wired yet. Keep EVENT_BUS=redis until kafkajs is added.");
  }

  async publishOrderEvent(_event: OrderDomainEvent): Promise<void> {
    throw new Error("Kafka producer is not wired yet. Keep EVENT_BUS=redis until kafkajs is added.");
  }

  async close(): Promise<void> {}
}
