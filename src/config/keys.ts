export const RedisKeys = {
  session: (sessionId: string) => `qp:session:${sessionId}`,
  loginAttempts: (identifier: string) => `qp:ratelimit:login:${identifier.toLowerCase()}`,
  brokerLoginAttempts: (userId: string, broker: string) =>
    `qp:ratelimit:broker:${userId}:${broker.toLowerCase()}`,
  instrumentExpiries: (brokerCode: string, symbol: string) =>
    `qp:inst:expiries:${brokerCode.toLowerCase()}:${symbol.toUpperCase()}`,
  instrumentStrikes: (brokerCode: string, symbol: string, expiry: string) =>
    `qp:inst:strikes:${brokerCode.toLowerCase()}:${symbol.toUpperCase()}:${expiry}`,
  instrumentLock: (brokerCode: string) => `qp:lock:inst:${brokerCode.toLowerCase()}`,
  optionChainSnapshot: (symbol: string, expiry: string) =>
    `qp:chain:${symbol.toUpperCase()}:${expiry}`,
  quoteLatest: (marketId: string) => `qp:quote:${marketId}`,
  marketTickChannel: (symbol: string, expiry: string) =>
    `qp:pubsub:chain:${symbol.toUpperCase()}:${expiry}`,
  marketTickStream: "qp:stream:market_ticks",
  orderEventStream: "qp:stream:order_events",
} as const;
