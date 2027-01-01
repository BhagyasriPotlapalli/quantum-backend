import { env } from "../../../config/db.js";
import { AppError } from "../../../utils/appError.js";
import { nextDailySessionExpiry } from "../../../utils/time.js";
import { type KotakFeedOptions, KotakMarketFeed } from "../feeds/kotakFeed.js";
import type {
  BrokerAdapter,
  BrokerGrant,
  BrokerMetadata,
  BrokerSession,
  MarketFeed,
} from "../types.js";

interface KotakCachedSession {
  sid: string;
  baseUrl?: string;
  hsServerId?: string;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeIndianMobile(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("+")) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  return trimmed;
}

export class KotakAdapter implements BrokerAdapter {
  public readonly broker = "kotak" as const;
  public readonly productionEnabled = true;
  public readonly capabilities = ["instruments", "market_data", "market_stream"] as const;

  private readonly sessionsByClientId = new Map<string, KotakCachedSession>();
  private readonly activeFeeds = new Map<string, KotakMarketFeed>();

  getMetadata(): BrokerMetadata {
    return {
      code: this.broker,
      name: "Kotak Neo",
      capabilities: [...this.capabilities],
      productionEnabled: this.productionEnabled,
      clientIdField: "ucc",
      requiredCredentialFields: ["consumer_key", "mobile_number", "ucc", "mpin"],
    };
  }

  async connect(
    credentials: Record<string, unknown>,
    connection?: Record<string, unknown>,
  ): Promise<BrokerGrant> {
    const consumerKey = asString(credentials.consumer_key ?? credentials.access_token);
    const mobileRaw = asString(connection?.mobile_number ?? credentials.mobile_number);
    const ucc = asString(connection?.ucc ?? credentials.ucc);
    const mpin = asString(connection?.mpin ?? credentials.mpin);
    const totp = asString(connection?.totp ?? credentials.totp);
    const directToken = asString(connection?.token ?? connection?.session_token);
    const directSid = asString(connection?.sid);

    const expiresAt = nextDailySessionExpiry(new Date(), 2, 0, "Asia/Kolkata");

    // Allow reusing an already-validated Kotak session token + sid
    if (directToken && directSid) {
      const clientId = ucc || mobileRaw;
      if (!clientId) {
        throw new AppError("Kotak ucc is required", 422, "KOTAK_UCC_REQUIRED");
      }
      this.sessionsByClientId.set(clientId, {
        sid: directSid,
        baseUrl: asString(connection?.base_url) || undefined,
        hsServerId: asString(connection?.hs_server_id) || undefined,
      });
      return {
        brokerClientId: clientId,
        accessToken: directToken,
        expiresAt,
      };
    }

    if (!consumerKey || !mobileRaw || !ucc || !mpin || !totp) {
      throw new AppError(
        "Kotak Neo login requires consumer_key, mobile_number, ucc, mpin, and totp.",
        422,
        "KOTAK_CREDENTIALS_REQUIRED",
      );
    }

    const authBaseUrl = (env.KOTAK_AUTH_BASE_URL || "https://mis.kotaksecurities.com").replace(
      /\/+$/,
      "",
    );
    const mobileNumber = normalizeIndianMobile(mobileRaw);

    // Step 1: TOTP login -> view token + sid
    const loginRes = await fetch(`${authBaseUrl}/login/1.0/tradeApiLogin`, {
      method: "POST",
      headers: {
        Authorization: consumerKey,
        "neo-fin-key": "neotradeapi",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mobileNumber, ucc, totp }),
    });

    const loginJson = (await loginRes.json().catch(() => null)) as {
      data?: Record<string, unknown>;
      message?: string;
      error?: string;
    } | null;

    const viewToken = asString(loginJson?.data?.token);
    const viewSid = asString(loginJson?.data?.sid);
    if (!loginRes.ok || !viewToken || !viewSid) {
      throw new AppError(
        loginJson?.message ?? loginJson?.error ?? "Kotak Neo TOTP login failed",
        loginRes.status >= 400 && loginRes.status < 500 ? loginRes.status : 502,
        "KOTAK_LOGIN_FAILED",
      );
    }

    // Step 2: MPIN validate -> trading token + sid + baseUrl
    const validateRes = await fetch(`${authBaseUrl}/login/1.0/tradeApiValidate`, {
      method: "POST",
      headers: {
        Authorization: viewToken,
        sid: viewSid,
        "neo-fin-key": "neotradeapi",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mpin }),
    });

    const validateJson = (await validateRes.json().catch(() => null)) as {
      data?: Record<string, unknown>;
      message?: string;
      error?: string;
    } | null;

    const accessToken = asString(validateJson?.data?.token);
    const sid = asString(validateJson?.data?.sid);
    if (!validateRes.ok || !accessToken || !sid) {
      throw new AppError(
        validateJson?.message ?? validateJson?.error ?? "Kotak Neo MPIN validation failed",
        validateRes.status >= 400 && validateRes.status < 500 ? validateRes.status : 502,
        "KOTAK_VALIDATE_FAILED",
      );
    }

    this.sessionsByClientId.set(ucc, {
      sid,
      baseUrl: asString(validateJson?.data?.baseUrl) || undefined,
      hsServerId: asString(validateJson?.data?.hsServerId) || undefined,
    });

    return {
      brokerClientId: ucc,
      accessToken,
      expiresAt,
      raw: validateJson?.data,
    };
  }

  createMarketFeed(session: BrokerSession, options: KotakFeedOptions = {}): MarketFeed {
    const cached = this.sessionsByClientId.get(session.brokerClientId);
    const feed = new KotakMarketFeed(session, {
      ...options,
      sid: options.sid ?? cached?.sid,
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
