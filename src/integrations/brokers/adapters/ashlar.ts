import { env } from "../../../config/db.js";
import { AppError } from "../../../utils/appError.js";
import { nextDailySessionExpiry } from "../../../utils/time.js";
import { type AshlarFeedOptions, AshlarMarketFeed } from "../feeds/ashlarFeed.js";
import type {
  BrokerAdapter,
  BrokerGrant,
  BrokerMetadata,
  BrokerSession,
  MarketFeed,
} from "../types.js";

interface AshlarCachedSession {
  marketDataToken: string;
  marketDataUserId: string;
  interactiveToken?: string;
  marketDataBaseUrl: string;
  wsUrl: string;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function resolveBaseUrl(override: string, fallbackBase: string, suffix: string): string {
  if (override) return override.replace(/\/+$/, "");
  const clean = fallbackBase.replace(/\/+$/, "");
  return clean ? `${clean}${suffix}` : "";
}

async function xtsLoginRequest(
  url: string,
  appKey: string,
  secretKey: string,
  source: string,
  label: string,
): Promise<{ token: string; userId: string; raw: Record<string, unknown> }> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secretKey, appKey, source }),
  });

  const json = (await response.json().catch(() => null)) as {
    type?: string;
    description?: string;
    result?: Record<string, unknown>;
  } | null;

  const token = asString(json?.result?.token);
  const userId = asString(json?.result?.userID);
  if (!response.ok || json?.type === "error" || !token) {
    throw new AppError(
      json?.description ?? `Ashlar XTS ${label} login failed`,
      response.status >= 400 && response.status < 500 ? response.status : 502,
      "ASHLAR_AUTH_FAILED",
    );
  }

  return { token, userId, raw: json?.result ?? {} };
}

export class AshlarAdapter implements BrokerAdapter {
  public readonly broker = "ashlar" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  private readonly sessionsByClientId = new Map<string, AshlarCachedSession>();
  private readonly activeFeeds = new Map<string, AshlarMarketFeed>();

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Ashlar Securities",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "client_id",
      requiredCredentialFields: [
        "client_id",
        "interactive_api_key",
        "interactive_api_secret",
        "market_api_key",
        "market_api_secret",
      ],
    };
  }

  async connect(
    credentials: Record<string, unknown>,
    connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    const base = (env.ASHLAR_BASE_URL || "").replace(/\/+$/, "");
    const marketDataBaseUrl = resolveBaseUrl(
      asString(connection?.market_data_base_url ?? process.env.ASHLAR_MARKETDATA_BASE_URL),
      base,
      "/apimarketdata",
    );
    const interactiveBaseUrl = resolveBaseUrl(
      asString(connection?.interactive_base_url ?? process.env.ASHLAR_INTERACTIVE_BASE_URL),
      base,
      "/interactive",
    );
    const wsUrl = asString(connection?.ws_url ?? process.env.ASHLAR_WS_URL) || base;
    const source = asString(connection?.source ?? process.env.ASHLAR_XTS_SOURCE) || "WebAPI";

    const clientId = asString(connection?.client_id ?? credentials.client_id);
    const directMarketToken = asString(
      connection?.market_data_token ?? connection?.access_token ?? credentials.access_token,
    );
    const marketApiKey = asString(credentials.market_api_key ?? credentials.api_key);
    const marketApiSecret = asString(credentials.market_api_secret ?? credentials.api_secret);
    const interactiveApiKey = asString(credentials.interactive_api_key);
    const interactiveApiSecret = asString(credentials.interactive_api_secret);

    const expiresAt = nextDailySessionExpiry(new Date(), 2, 0, "Asia/Kolkata");

    // Reuse pre-obtained market data token directly when provided
    if (directMarketToken && clientId) {
      this.sessionsByClientId.set(clientId, {
        marketDataToken: directMarketToken,
        marketDataUserId: asString(connection?.user_id) || clientId,
        interactiveToken: asString(connection?.interactive_token) || undefined,
        marketDataBaseUrl,
        wsUrl,
      });
      return {
        brokerClientId: clientId,
        accessToken: directMarketToken,
        expiresAt,
      };
    }

    if (!marketApiKey || !marketApiSecret) {
      throw new AppError(
        "Ashlar XTS login requires market_api_key and market_api_secret (or a pre-obtained access_token).",
        422,
        "ASHLAR_CREDENTIALS_REQUIRED",
      );
    }

    if (!marketDataBaseUrl) {
      throw new AppError(
        "ASHLAR_BASE_URL or ASHLAR_MARKETDATA_BASE_URL is required for Ashlar XTS login.",
        500,
        "ASHLAR_BASE_URL_MISSING",
      );
    }

    // Step 1: Market Data XTS login
    const marketLogin = await xtsLoginRequest(
      `${marketDataBaseUrl}/auth/login`,
      marketApiKey,
      marketApiSecret,
      source,
      "market data",
    );

    // Step 2: Optional Interactive XTS login when interactive keys are provided
    let interactiveLogin: { token: string; userId: string; raw: Record<string, unknown> } | null =
      null;
    if (interactiveApiKey && interactiveApiSecret && interactiveBaseUrl) {
      interactiveLogin = await xtsLoginRequest(
        `${interactiveBaseUrl}/user/session`,
        interactiveApiKey,
        interactiveApiSecret,
        source,
        "interactive",
      );
    }

    const brokerClientId = clientId || interactiveLogin?.userId || marketLogin.userId || marketApiKey;
    const marketDataUserId = marketLogin.userId || brokerClientId;

    this.sessionsByClientId.set(brokerClientId, {
      marketDataToken: marketLogin.token,
      marketDataUserId,
      interactiveToken: interactiveLogin?.token,
      marketDataBaseUrl,
      wsUrl,
    });

    return {
      brokerClientId,
      accessToken: marketLogin.token,
      expiresAt,
      raw: {
        market_data: marketLogin.raw,
        ...(interactiveLogin ? { interactive: interactiveLogin.raw } : {}),
      },
    };
  }

  createMarketFeed(session: BrokerSession, options: AshlarFeedOptions = {}): MarketFeed {
    const cached = this.sessionsByClientId.get(session.brokerClientId);
    const feed = new AshlarMarketFeed(session, {
      ...options,
      wsUrl: options.wsUrl ?? cached?.wsUrl,
      marketDataBaseUrl: options.marketDataBaseUrl ?? cached?.marketDataBaseUrl,
      marketDataToken: options.marketDataToken ?? cached?.marketDataToken ?? session.accessToken,
      xtsUserId: options.xtsUserId ?? cached?.marketDataUserId ?? session.brokerClientId,
    });
    this.activeFeeds.set(session.brokerAccountId, feed);
    return feed;
  }

  async disconnect(session?: BrokerSession): Promise<void> {
    if (!session) {
      await Promise.allSettled(
        Array.from(this.activeFeeds.values()).map((feed) => feed.disconnect()),
      );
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
