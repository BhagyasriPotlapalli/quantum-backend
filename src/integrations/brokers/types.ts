export type BrokerId = "kotak" | "dhan" | "zerodha" | "ashlar";

export type BrokerCapability = "instruments" | "market_data" | "market_stream";

export type ConnectionStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "expired"
  | "error";

export interface BrokerMetadata {
  code: BrokerId;
  name: string;
  capabilities: BrokerCapability[];
  productionEnabled: boolean;
  clientIdField: string;
  requiredCredentialFields: string[];
}

export interface BrokerGrant {
  brokerClientId: string;
  accessToken: string;
  expiresAt: Date;
  raw?: Record<string, unknown>;
}

export interface BrokerSession {
  brokerAccountId: string;
  broker: BrokerId;
  brokerClientId: string;
  accessToken: string;
  sessionGeneration: number;
  expiresAt: Date;
}

export interface OptionTarget {
  marketId: string;
  symbol: string;
  expiry: string;
  strike: string;
  optionType: "CE" | "PE";
  brokerToken: string;
  exchangeSegment: string;
}

export interface MarketFeed {
  readonly isMock: boolean;
  readonly optionBatchSize: number;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  subscribeOptions(targets: OptionTarget[]): Promise<string[]>;
  unsubscribeOptions(marketIds: string[]): Promise<void>;
}

export interface BrokerAdapter {
  readonly broker: BrokerId;
  readonly productionEnabled: boolean;
  readonly capabilities: readonly BrokerCapability[];
  getMetadata(): BrokerMetadata;
  connect(
    credentials: Record<string, unknown>,
    connection?: Record<string, unknown>,
  ): Promise<BrokerGrant>;
  disconnect(session?: BrokerSession): Promise<void>;
  createMarketFeed?(session: BrokerSession): MarketFeed;
}
