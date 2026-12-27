export interface MarketTickEvent {
  symbol: string;
  expiry: string;
  marketId: string;
  strike: string;
  optionType: "CE" | "PE";
  ltp?: number;
  iv?: number | null;
  oi?: number;
  volume?: number;
  bid?: number;
  ask?: number;
  exchangeTimestamp?: string;
  broker: string;
  receivedAt: string;
}

export interface OrderDomainEvent {
  eventType:
    | "ORDER_SPLIT_PLACED"
    | "ORDER_CREATED"
    | "ORDER_FILLED"
    | "ORDER_CANCELLED"
    | "ORDER_CLOSED";
  parentOrderId?: string;
  orderId?: string;
  userId: string;
  brokerAccountId?: string;
  symbol: string;
  exchange: string;
  lots: number;
  quantity: number;
  timestamp: string;
  payload?: Record<string, unknown>;
}

/**
 * Broker-agnostic event bus seam.
 * Uses Redis Pub/Sub + Streams today; swap in KafkaEventPublisher later without
 * changing business logic in orders, option-chain, or risk modules.
 */
export interface EventPublisher {
  readonly transport: "redis" | "kafka";
  publishMarketTick(event: MarketTickEvent): Promise<void>;
  publishOrderEvent(event: OrderDomainEvent): Promise<void>;
  close(): Promise<void>;
}
