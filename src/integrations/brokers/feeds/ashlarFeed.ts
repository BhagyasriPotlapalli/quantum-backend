import WebSocket from "ws";
import { marketGateway } from "../../../socket/socket.js";
import type { OptionTick } from "../../../services/optionChainService.js";
import { ServiceUnavailableError } from "../../../utils/appError.js";
import type { BrokerSession, MarketFeed, OptionTarget } from "../types.js";

export type AshlarTickCallback = (tick: Omit<OptionTick, "sequence">) => void;

export interface AshlarFeedOptions {
  wsUrl?: string;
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

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function defaultParseAshlarMessage(
  raw: string,
  targetsByToken: ReadonlyMap<string, OptionTarget>,
): Array<Omit<OptionTick, "sequence">> {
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

  const receivedAt = new Date().toISOString();
  const ticks: Array<Omit<OptionTick, "sequence">> = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const tokenRaw =
      row.token ??
      row.instrument_token ??
      row.instrumentToken ??
      row.exchangeInstrumentID ??
      row.security_id;
    if (tokenRaw === undefined || tokenRaw === null) continue;

    const target = targetsByToken.get(String(tokenRaw));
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

    if (typeof row.exchangeTimestamp === "string") {
      tick.exchangeTimestamp = row.exchangeTimestamp;
    } else if (typeof row.timestamp === "string") {
      tick.exchangeTimestamp = row.timestamp;
    }

    ticks.push(tick);
  }

  return ticks;
}

export class AshlarMarketFeed implements MarketFeed {
  public readonly isMock = false;
  public readonly optionBatchSize = 100;

  private readonly session: BrokerSession;
  private readonly wsUrl: string;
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
    this.wsUrl = (options.wsUrl ?? process.env.ASHLAR_WS_URL ?? "").trim();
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
    this.parseMessage = options.parseMessage ?? defaultParseAshlarMessage;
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
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.wsUrl, {
        headers: {
          Authorization: `Bearer ${this.session.accessToken}`,
        },
      });
      this.socket = ws;

      ws.on("open", () => {
        settled = true;
        const authPayload = this.buildAuthPayload?.(this.session);
        if (authPayload) {
          ws.send(JSON.stringify(authPayload));
        }
        if (this.targetsByToken.size > 0) {
          this.sendSubscribe(Array.from(this.targetsByToken.values()));
        }
        resolve();
      });

      ws.on("message", (data) => {
        const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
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

  private sendSubscribe(targets: OptionTarget[]): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < targets.length; i += this.optionBatchSize) {
      const batch = targets.slice(i, i + this.optionBatchSize);
      this.socket.send(JSON.stringify(this.buildSubscribePayload(batch)));
    }
  }

  async subscribeOptions(targets: OptionTarget[]): Promise<string[]> {
    const accepted: OptionTarget[] = [];
    for (const target of targets) {
      if (!target.brokerToken.trim()) continue;
      this.targetsByMarketId.set(target.marketId, target);
      this.targetsByToken.set(target.brokerToken.trim(), target);
      accepted.push(target);
    }
    if (accepted.length > 0) {
      this.sendSubscribe(accepted);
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
    if (removed.length > 0 && this.socket && this.socket.readyState === WebSocket.OPEN) {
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
