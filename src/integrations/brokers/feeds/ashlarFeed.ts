import WebSocket from "ws";
import { marketGateway } from "../../../socket/socket.js";
import type { OptionTick } from "../../../services/optionChainService.js";
import { ServiceUnavailableError } from "../../../utils/appError.js";
import type { BrokerSession, MarketFeed, OptionTarget } from "../types.js";

export type AshlarTickCallback = (tick: Omit<OptionTick, "sequence">) => void;

export type AshlarFeedProtocol = "xts" | "raw";

export interface AshlarFeedOptions {
  protocol?: AshlarFeedProtocol;
  wsUrl?: string;
  marketDataBaseUrl?: string;
  socketPath?: string;
  xtsUserId?: string;
  marketDataToken?: string;
  eioVersion?: 3 | 4;
  publishFormat?: "JSON" | "Binary";
  broadcastMode?: "Full" | "Partial";
  messageCodes?: number[];
  onTick?: AshlarTickCallback;
  onError?: (error: Error) => void;
  reconnect?: boolean;
  reconnectDelayMs?: number;
  buildAuthPayload?: (session: BrokerSession) => Record<string, unknown> | null;
  buildSubscribePayload?: (targets: OptionTarget[]) => Record<string, unknown>;
  buildUnsubscribePayload?: (targets: OptionTarget[]) => Record<string, unknown>;
  parseMessage?: (
    raw: string,
    targetsByToken: ReadonlyMap<string, OptionTarget>,
  ) => Array<Omit<OptionTick, "sequence">>;
}

const DEFAULT_XTS_MESSAGE_CODES = [1501, 1510];

const XTS_SEGMENT_IDS: Record<string, number> = {
  NSE: 1,
  NSE_EQ: 1,
  NSE_CM: 1,
  NSECM: 1,
  NFO: 2,
  NSE_FNO: 2,
  NSE_FO: 2,
  NSEFO: 2,
  CDS: 3,
  NSE_CURRENCY: 3,
  NSECD: 3,
  BSE: 11,
  BSE_EQ: 11,
  BSE_CM: 11,
  BSECM: 11,
  BFO: 12,
  BSE_FNO: 12,
  BSE_FO: 12,
  BSEFO: 12,
  MCX: 51,
  MCX_COMM: 51,
  MCX_FO: 51,
  MCXFO: 51,
};

export function normalizeXtsSegmentId(segment: string): number {
  const key = segment.trim().toUpperCase();
  const numeric = Number(key);
  if (Number.isInteger(numeric) && numeric > 0) return numeric;
  return XTS_SEGMENT_IDS[key] ?? 2;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function parseTimestamp(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const ms = value > 1e12 ? value : value * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
    const asNum = Number(value);
    if (Number.isFinite(asNum) && asNum > 0) {
      const ms = asNum > 1e12 ? asNum : asNum * 1000;
      return new Date(ms).toISOString();
    }
  }
  return undefined;
}

export function buildXtsSocketUrl(
  baseWsUrl: string,
  params: {
    token: string;
    userId: string;
    socketPath?: string;
    eioVersion?: 3 | 4;
    publishFormat?: "JSON" | "Binary";
    broadcastMode?: "Full" | "Partial";
  },
): string {
  const url = new URL(baseWsUrl);
  if (url.protocol === "https:") url.protocol = "wss:";
  if (url.protocol === "http:") url.protocol = "ws:";

  if (params.socketPath) {
    const cleanPath = `/${params.socketPath.replace(/^\/+|\/+$/g, "")}/`;
    url.pathname = cleanPath;
  } else if (!url.pathname || url.pathname === "/") {
    url.pathname = "/apimarketdata/socket.io/";
  } else if (!url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }

  url.searchParams.set("token", params.token);
  url.searchParams.set("userID", params.userId);
  url.searchParams.set("publishFormat", params.publishFormat ?? "JSON");
  url.searchParams.set("broadcastMode", params.broadcastMode ?? "Full");
  url.searchParams.set("EIO", String(params.eioVersion ?? 4));
  url.searchParams.set("transport", "websocket");
  return url.toString();
}

export function parseAshlarXtsEvent(
  eventName: string,
  rawPayload: unknown,
  targetsByToken: ReadonlyMap<string, OptionTarget>,
  receivedAt = new Date().toISOString(),
): Array<Omit<OptionTick, "sequence">> {
  if (!eventName.startsWith("1501") && !eventName.startsWith("1502") && !eventName.startsWith("1510") && !eventName.startsWith("1512")) {
    return [];
  }

  let data: unknown = rawPayload;
  if (typeof rawPayload === "string") {
    try {
      data = JSON.parse(rawPayload);
    } catch {
      return [];
    }
  }
  if (!data || typeof data !== "object") return [];

  const row = data as Record<string, unknown>;
  const tokenRaw = row.ExchangeInstrumentID ?? row.exchangeInstrumentID ?? row.token;
  if (tokenRaw === undefined || tokenRaw === null) return [];

  const target = targetsByToken.get(String(tokenRaw).trim());
  if (!target) return [];

  const touchline =
    row.Touchline && typeof row.Touchline === "object"
      ? (row.Touchline as Record<string, unknown>)
      : row;

  const tick: Omit<OptionTick, "sequence"> = {
    marketId: target.marketId,
    symbol: target.symbol,
    expiry: target.expiry,
    strike: target.strike,
    optionType: target.optionType,
    broker: "ashlar",
    receivedAt,
  };

  const ltp = toFiniteNumber(touchline.LastTradedPrice ?? row.LastTradedPrice ?? row.ltp);
  if (ltp !== undefined) tick.ltp = ltp;

  const volume = toFiniteNumber(
    touchline.TotalTradedQuantity ?? row.TotalTradedQuantity ?? row.volume,
  );
  if (volume !== undefined) tick.volume = volume;

  const oi = toFiniteNumber(row.OpenInterest ?? touchline.OpenInterest ?? row.oi);
  if (oi !== undefined) tick.oi = oi;

  const bidInfo = touchline.BidInfo as Record<string, unknown> | undefined;
  const bids = row.Bids as Array<Record<string, unknown>> | undefined;
  const bid = toFiniteNumber(bidInfo?.Price ?? bids?.[0]?.Price ?? row.bid);
  if (bid !== undefined) tick.bid = bid;

  const askInfo = touchline.AskInfo as Record<string, unknown> | undefined;
  const asks = row.Asks as Array<Record<string, unknown>> | undefined;
  const ask = toFiniteNumber(askInfo?.Price ?? asks?.[0]?.Price ?? row.ask);
  if (ask !== undefined) tick.ask = ask;

  const exchangeTimestamp = parseTimestamp(
    touchline.LastUpdateTime ?? row.ExchangeTimeStamp ?? row.LastUpdateTime,
  );
  if (exchangeTimestamp) tick.exchangeTimestamp = exchangeTimestamp;

  if (
    tick.ltp !== undefined ||
    tick.volume !== undefined ||
    tick.oi !== undefined ||
    tick.bid !== undefined ||
    tick.ask !== undefined
  ) {
    return [tick];
  }

  return [];
}

export function parseAshlarMessage(
  raw: string,
  targetsByToken: ReadonlyMap<string, OptionTarget>,
  receivedAt = new Date().toISOString(),
): Array<Omit<OptionTick, "sequence">> {
  // Socket.IO EVENT frame: 42["1501-json-full", "{...}"]
  if (raw.startsWith("42")) {
    try {
      const parsed = JSON.parse(raw.slice(2)) as unknown;
      if (Array.isArray(parsed) && typeof parsed[0] === "string") {
        return parseAshlarXtsEvent(parsed[0], parsed[1], targetsByToken, receivedAt);
      }
    } catch {
      return [];
    }
    return [];
  }

  // Raw JSON payload fallback
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return [];
  }

  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object"
      ? Array.isArray((payload as { data?: unknown }).data)
        ? (payload as { data: unknown[] }).data
        : [payload]
      : [];

  const ticks: Array<Omit<OptionTick, "sequence">> = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const tokenRaw =
      row.token ??
      row.instrument_token ??
      row.instrumentToken ??
      row.ExchangeInstrumentID ??
      row.exchangeInstrumentID ??
      row.security_id;
    if (tokenRaw === undefined || tokenRaw === null) continue;

    const target = targetsByToken.get(String(tokenRaw).trim());
    if (!target) continue;

    const tick: Omit<OptionTick, "sequence"> = {
      marketId: target.marketId,
      symbol: target.symbol,
      expiry: target.expiry,
      strike: target.strike,
      optionType: target.optionType,
      broker: "ashlar",
      receivedAt,
    };

    const ltp = toFiniteNumber(row.ltp ?? row.last_price ?? row.LastTradedPrice);
    if (ltp !== undefined) tick.ltp = ltp;

    const oi = toFiniteNumber(row.oi ?? row.open_interest ?? row.OpenInterest);
    if (oi !== undefined) tick.oi = oi;

    const volume = toFiniteNumber(row.volume ?? row.TotalTradedQuantity);
    if (volume !== undefined) tick.volume = volume;

    const bid = toFiniteNumber(row.bid ?? row.best_bid ?? row.bidPrice);
    if (bid !== undefined) tick.bid = bid;

    const ask = toFiniteNumber(row.ask ?? row.best_ask ?? row.askPrice);
    if (ask !== undefined) tick.ask = ask;

    const exchangeTimestamp = parseTimestamp(row.exchangeTimestamp ?? row.timestamp);
    if (exchangeTimestamp) tick.exchangeTimestamp = exchangeTimestamp;

    if (
      tick.ltp !== undefined ||
      tick.volume !== undefined ||
      tick.oi !== undefined ||
      tick.bid !== undefined ||
      tick.ask !== undefined
    ) {
      ticks.push(tick);
    }
  }

  return ticks;
}

export class AshlarMarketFeed implements MarketFeed {
  public readonly isMock = false;
  // Matches Ashlar XTS per-event subscription limit (Touch Line / Depth / OI / LTP: 50)
  public readonly optionBatchSize = 50;

  private readonly session: BrokerSession;
  private readonly protocol: AshlarFeedProtocol;
  private readonly wsUrl: string;
  private readonly marketDataBaseUrl: string;
  private readonly socketPath?: string;
  private readonly xtsUserId: string;
  private readonly marketDataToken: string;
  private readonly eioVersion: 3 | 4;
  private readonly publishFormat: "JSON" | "Binary";
  private readonly broadcastMode: "Full" | "Partial";
  private readonly messageCodes: number[];
  private readonly onTick: AshlarTickCallback;
  private readonly onError?: (error: Error) => void;
  private readonly reconnect: boolean;
  private readonly reconnectDelayMs: number;
  private readonly buildAuthPayload?: (session: BrokerSession) => Record<string, unknown> | null;
  private readonly buildSubscribePayload: (targets: OptionTarget[]) => Record<string, unknown>;
  private readonly buildUnsubscribePayload: (targets: OptionTarget[]) => Record<string, unknown>;
  private readonly parseMessage: (
    raw: string,
    targetsByToken: ReadonlyMap<string, OptionTarget>,
  ) => Array<Omit<OptionTick, "sequence">>;

  private socket: WebSocket | null = null;
  private manuallyClosed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly targetsByMarketId = new Map<string, OptionTarget>();
  private readonly targetsByToken = new Map<string, OptionTarget>();

  constructor(session: BrokerSession, options: AshlarFeedOptions = {}) {
    this.session = session;
    this.protocol = options.protocol ?? "xts";
    this.wsUrl = (options.wsUrl ?? process.env.ASHLAR_WS_URL ?? "").trim();
    this.marketDataBaseUrl = (
      options.marketDataBaseUrl ??
      process.env.ASHLAR_MARKETDATA_BASE_URL ??
      ""
    )
      .trim()
      .replace(/\/+$/, "");
    this.socketPath = options.socketPath ?? process.env.ASHLAR_MARKETDATA_SOCKET_PATH;
    this.xtsUserId = options.xtsUserId ?? session.brokerClientId;
    this.marketDataToken = options.marketDataToken ?? session.accessToken;
    this.eioVersion = options.eioVersion ?? 4;
    this.publishFormat = options.publishFormat ?? "JSON";
    this.broadcastMode = options.broadcastMode ?? "Full";
    this.messageCodes = options.messageCodes ?? DEFAULT_XTS_MESSAGE_CODES;
    this.onTick = options.onTick ?? ((tick) => marketGateway.publishTick(tick));
    this.onError = options.onError;
    this.reconnect = options.reconnect ?? true;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 3000;
    this.buildAuthPayload = options.buildAuthPayload;
    this.buildSubscribePayload =
      options.buildSubscribePayload ??
      ((targets) => ({
        action: "subscribe",
        mode: "full",
        instruments: targets.map((t) => `${t.exchangeSegment}:${t.brokerToken}`),
      }));
    this.buildUnsubscribePayload =
      options.buildUnsubscribePayload ??
      ((targets) => ({
        action: "unsubscribe",
        instruments: targets.map((t) => `${t.exchangeSegment}:${t.brokerToken}`),
      }));
    this.parseMessage = options.parseMessage ?? parseAshlarMessage;
  }

  async connect(): Promise<void> {
    if (!this.wsUrl) {
      throw new ServiceUnavailableError(
        "ASHLAR_WS_URL is not configured. Set ASHLAR_WS_URL in .env or pass wsUrl from your Ashlar API dashboard.",
        "ASHLAR_WS_URL_NOT_CONFIGURED",
      );
    }
    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    this.manuallyClosed = false;
    await this.openSocket();
  }

  private openSocket(): Promise<void> {
    const connectUrl =
      this.protocol === "xts"
        ? buildXtsSocketUrl(this.wsUrl, {
            token: this.marketDataToken,
            userId: this.xtsUserId,
            socketPath: this.socketPath,
            eioVersion: this.eioVersion,
            publishFormat: this.publishFormat,
            broadcastMode: this.broadcastMode,
          })
        : this.wsUrl;

    const headers =
      this.protocol === "raw"
        ? { Authorization: `Bearer ${this.marketDataToken}` }
        : undefined;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(connectUrl, headers ? { headers } : undefined);
      this.socket = ws;

      ws.on("open", () => {
        settled = true;
        if (this.protocol === "raw") {
          const authPayload = this.buildAuthPayload?.(this.session);
          if (authPayload) ws.send(JSON.stringify(authPayload));
          if (this.targetsByToken.size > 0) {
            this.sendRawSubscribe(Array.from(this.targetsByToken.values()));
          }
        }
        resolve();
      });

      ws.on("message", (data) => {
        const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);

        // Engine.IO control frames for XTS Socket.IO-over-WebSocket
        if (this.protocol === "xts") {
          if (text.startsWith("0")) {
            if (this.eioVersion === 4) {
              ws.send("40");
            }
            if (this.targetsByToken.size > 0) {
              void this.sendXtsSubscription("POST", Array.from(this.targetsByToken.values())).catch(
                (err) => this.onError?.(err instanceof Error ? err : new Error(String(err))),
              );
            }
            return;
          }
          if (text === "2") {
            ws.send("3");
            return;
          }
          if (text.startsWith("40") || text === "3") {
            return;
          }
        }

        const ticks = this.parseMessage(text, this.targetsByToken);
        for (const tick of ticks) {
          this.onTick(tick);
        }
      });

      ws.on("error", (err) => {
        this.onError?.(err);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      ws.on("close", () => {
        if (this.socket === ws) {
          this.socket = null;
        }
        if (!settled) {
          settled = true;
          reject(new Error("Ashlar WebSocket closed before opening"));
          return;
        }
        if (!this.manuallyClosed && this.reconnect) {
          this.scheduleReconnect();
        }
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manuallyClosed) return;
      void this.openSocket().catch((err) => {
        this.onError?.(err instanceof Error ? err : new Error(String(err)));
        if (!this.manuallyClosed && this.reconnect) {
          this.scheduleReconnect();
        }
      });
    }, this.reconnectDelayMs);
    this.reconnectTimer.unref();
  }

  private sendRawSubscribe(targets: OptionTarget[]): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < targets.length; i += this.optionBatchSize) {
      const batch = targets.slice(i, i + this.optionBatchSize);
      this.socket.send(JSON.stringify(this.buildSubscribePayload(batch)));
    }
  }

  private async sendXtsSubscription(
    method: "POST" | "PUT",
    targets: OptionTarget[],
  ): Promise<void> {
    if (!this.marketDataBaseUrl || targets.length === 0) return;
    const url = `${this.marketDataBaseUrl}/instruments/subscription`;

    for (let i = 0; i < targets.length; i += this.optionBatchSize) {
      const batch = targets.slice(i, i + this.optionBatchSize);
      const instruments = batch
        .map((t) => ({
          exchangeSegment: normalizeXtsSegmentId(t.exchangeSegment),
          exchangeInstrumentID: Number(t.brokerToken),
        }))
        .filter((item) => Number.isInteger(item.exchangeInstrumentID) && item.exchangeInstrumentID > 0);

      if (instruments.length === 0) continue;

      for (const xtsMessageCode of this.messageCodes) {
        const res = await fetch(url, {
          method,
          headers: {
            "Content-Type": "application/json",
            Authorization: this.marketDataToken,
          },
          body: JSON.stringify({ instruments, xtsMessageCode }),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new Error(
            `Ashlar XTS ${method === "POST" ? "subscribe" : "unsubscribe"} failed (${res.status}): ${errText}`,
          );
        }
      }
    }
  }

  async subscribeOptions(targets: OptionTarget[]): Promise<string[]> {
    const accepted: OptionTarget[] = [];
    for (const target of targets) {
      const token = target.brokerToken.trim();
      if (!token) continue;
      this.targetsByMarketId.set(target.marketId, target);
      this.targetsByToken.set(token, target);
      accepted.push(target);
    }

    if (accepted.length > 0) {
      if (this.protocol === "xts") {
        await this.sendXtsSubscription("POST", accepted);
      } else {
        this.sendRawSubscribe(accepted);
      }
    }

    return accepted.map((t) => t.marketId);
  }

  async unsubscribeOptions(marketIds: string[]): Promise<void> {
    const removed: OptionTarget[] = [];
    for (const marketId of marketIds) {
      const target = this.targetsByMarketId.get(marketId);
      if (!target) continue;
      this.targetsByMarketId.delete(marketId);
      this.targetsByToken.delete(target.brokerToken.trim());
      removed.push(target);
    }

    if (removed.length === 0) return;

    if (this.protocol === "xts") {
      await this.sendXtsSubscription("PUT", removed);
    } else if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      for (let i = 0; i < removed.length; i += this.optionBatchSize) {
        const batch = removed.slice(i, i + this.optionBatchSize);
        this.socket.send(JSON.stringify(this.buildUnsubscribePayload(batch)));
      }
    }
  }

  async disconnect(): Promise<void> {
    this.manuallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.socket;
    this.socket = null;
    if (!ws) return;

    await new Promise<void>((resolve) => {
      if (ws.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      ws.once("close", () => resolve());
      ws.close();
    });
  }
}
