import { ServiceUnavailableError } from "../../../utils/appError.js";
import { nextDailySessionExpiry } from "../../../utils/time.js";
import { type AshlarFeedOptions, AshlarMarketFeed } from "../feeds/ashlarFeed.js";
import type {
  BrokerAdapter,
  BrokerGrant,
  BrokerMetadata,
  BrokerSession,
  MarketFeed,
} from "../types.js";

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export class AshlarAdapter implements BrokerAdapter {
  public readonly broker = "ashlar" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  private readonly activeFeeds = new Map<string, AshlarMarketFeed>();

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Ashlar Securities",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "client_id",
      requiredCredentialFields: ["api_key", "api_secret"],
    };
  }

  async connect(
    credentials: Record<string, unknown>,
    connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    const accessToken = asString(connection?.access_token ?? credentials.access_token);
    const clientId = asString(connection?.client_id ?? credentials.client_id ?? credentials.api_key);
    if (accessToken && clientId) {
      return {
        brokerClientId: clientId,
        accessToken,
        expiresAt: nextDailySessionExpiry(new Date(), 2, 0, "Asia/Kolkata"),
      };
    }

    throw new ServiceUnavailableError(
      "Ashlar live login handshake requires an access_token or your Ashlar API login endpoint spec.",
      "BROKER_ADAPTER_NOT_IMPLEMENTED",
    );
  }

  createMarketFeed(session: BrokerSession, options: AshlarFeedOptions = {}): MarketFeed {
    const feed = new AshlarMarketFeed(session, options);
    this.activeFeeds.set(session.brokerAccountId, feed);
    return feed;
  }

  async disconnect(session?: BrokerSession): Promise<void> {
    if (!session) {
      await Promise.allSettled(Array.from(this.activeFeeds.values()).map((feed) => feed.disconnect()));
      this.activeFeeds.clear();
      return;
    }
    const feed = this.activeFeeds.get(session.brokerAccountId);
    if (feed) {
      this.activeFeeds.delete(session.brokerAccountId);
      await feed.disconnect();
    }
  }
}
