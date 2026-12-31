import { createHash } from "node:crypto";
import { AppError } from "../../../utils/appError.js";
import { nextDailySessionExpiry } from "../../../utils/time.js";
import { type ZerodhaFeedOptions, ZerodhaMarketFeed } from "../feeds/zerodhaFeed.js";
import type {
  BrokerAdapter,
  BrokerGrant,
  BrokerMetadata,
  BrokerSession,
  MarketFeed,
} from "../types.js";

const KITE_TOKEN_URL = "https://api.kite.trade/session/token";

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export class ZerodhaAdapter implements BrokerAdapter {
  public readonly broker = "zerodha" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  private readonly apiKeysByClientId = new Map<string, string>();
  private readonly activeFeeds = new Map<string, ZerodhaMarketFeed>();

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Zerodha Kite",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "user_id",
      requiredCredentialFields: ["api_key", "api_secret"],
    };
  }

  async connect(
    credentials: Record<string, unknown>,
    connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    const apiKey = asString(credentials.api_key);
    const apiSecret = asString(credentials.api_secret);
    const directAccessToken = asString(connection?.access_token ?? credentials.access_token);
    const requestToken = asString(connection?.request_token ?? credentials.request_token);
    const userId = asString(connection?.user_id ?? credentials.user_id);

    if (!apiKey) {
      throw new AppError("Zerodha api_key is required", 422, "ZERODHA_API_KEY_REQUIRED");
    }

    const expiresAt = nextDailySessionExpiry(new Date(), 6, 0, "Asia/Kolkata");

    if (directAccessToken) {
      const brokerClientId = userId || apiKey;
      this.apiKeysByClientId.set(brokerClientId, apiKey);
      return {
        brokerClientId,
        accessToken: directAccessToken,
        expiresAt,
      };
    }

    if (!apiSecret || !requestToken) {
      throw new AppError(
        "Provide either access_token or both api_secret and request_token for Zerodha Kite login.",
        422,
        "ZERODHA_TOKEN_REQUIRED",
      );
    }

    const checksum = createHash("sha256")
      .update(`${apiKey}${requestToken}${apiSecret}`)
      .digest("hex");

    const body = new URLSearchParams({
      api_key: apiKey,
      request_token: requestToken,
      checksum,
    });

    const response = await fetch(KITE_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Kite-Version": "3",
      },
      body: body.toString(),
    });

    const json = (await response.json().catch(() => null)) as
      | { status?: string; message?: string; data?: Record<string, unknown> }
      | null;

    if (!response.ok || json?.status !== "success" || !json.data) {
      throw new AppError(
        json?.message ?? "Zerodha Kite token exchange failed",
        response.status >= 400 && response.status < 500 ? response.status : 502,
        "ZERODHA_AUTH_FAILED",
      );
    }

    const accessToken = asString(json.data.access_token);
    const brokerClientId = asString(json.data.user_id) || userId || apiKey;
    if (!accessToken) {
      throw new AppError("Zerodha Kite response did not include access_token", 502, "ZERODHA_AUTH_FAILED");
    }

    this.apiKeysByClientId.set(brokerClientId, apiKey);

    return {
      brokerClientId,
      accessToken,
      expiresAt,
      raw: json.data,
    };
  }

  createMarketFeed(session: BrokerSession, options: ZerodhaFeedOptions = {}): MarketFeed {
    const apiKey = options.apiKey ?? this.apiKeysByClientId.get(session.brokerClientId);
    const feed = new ZerodhaMarketFeed(session, { ...options, apiKey });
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
