import { AppError } from "../../../utils/appError.js";
import { nextDailySessionExpiry } from "../../../utils/time.js";
import { type DhanFeedOptions, DhanMarketFeed } from "../feeds/dhanFeed.js";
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

export class DhanAdapter implements BrokerAdapter {
  public readonly broker = "dhan" as const;
  public readonly productionEnabled = false;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  private readonly activeFeeds = new Map<string, DhanMarketFeed>();

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "DhanHQ",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "client_id",
      requiredCredentialFields: ["client_id", "access_token"],
    };
  }

  async connect(
    credentials: Record<string, unknown>,
    connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    const clientId = asString(connection?.client_id ?? credentials.client_id);
    const accessToken = asString(connection?.access_token ?? credentials.access_token);
    if (!clientId || !accessToken) {
      throw new AppError(
        "DhanHQ client_id and access_token are required",
        422,
        "DHAN_CREDENTIALS_REQUIRED",
      );
    }

    return {
      brokerClientId: clientId,
      accessToken,
      expiresAt: nextDailySessionExpiry(new Date(), 2, 0, "Asia/Kolkata"),
    };
  }

  createMarketFeed(session: BrokerSession, options: DhanFeedOptions = {}): MarketFeed {
    const feed = new DhanMarketFeed(session, options);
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
