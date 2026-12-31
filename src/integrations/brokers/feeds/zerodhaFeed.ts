import WebSocket from "ws";
import { marketGateway } from "../../../socket/socket.js";
import type { OptionTick } from "../../../services/optionChainService.js";
import type { BrokerSession, MarketFeed, OptionTarget } from "../types.js";

export type ZerodhaTickCallback = (tick: Omit<OptionTick, "sequence">) => void;

export interface ZerodhaFeedOptions {
  apiKey?: string;
  wsUrl?: string;
  mode?: "ltp" | "quote" | "full";
  onTick?: ZerodhaTickCallback;
  onError?: (error: Error) => void;
  reconnect?: boolean;
  reconnectDelayMs?: number;
}

const DEFAULT_WS_URL = "wss://ws.kite.trade";

function divisorForTarget(token: number, target?: OptionTarget): number {
  const seg = target?.exchangeSegment.toUpperCase() ?? "";
  if (seg === "CDS" || seg === "BCD") return 10_000_000;
  const segmentCode = token & 0xff;
  if (segmentCode === 3 || segmentCode === 6) return 10_000_000;
  return 100;
}

export function parseZerodhaPacketBuffer(
  buffer: Buffer,
  targetsByToken: ReadonlyMap<string, OptionTarget>,
  receivedAt = new Date().toISOString(),
): Array<Omit<OptionTick, "sequence">> {
  // Ignore 1-byte heartbeats
  if (buffer.length < 2) return [];

  const packetCount = buffer.readUInt16BE(0);
  const ticks: Array<Omit<OptionTick, "sequence">> = [];
  let offset = 2;

  for (let i = 0; i < packetCount; i += 1) {
    if (offset + 2 > buffer.length) break;
    const packetLength = buffer.readUInt16BE(offset);
    offset += 2;
    if (offset + packetLength > buffer.length) break;

    const pkt = buffer.subarray(offset, offset + packetLength);
    offset += packetLength;

    if (packetLength < 8) continue;

    const instrumentToken = pkt.readUInt32BE(0);
    const target = targetsByToken.get(String(instrumentToken));
    if (!target) continue;

    const divisor = divisorForTarget(instrumentToken, target);
    const tick: Omit<OptionTick, "sequence"> = {
      marketId: target.marketId,
      symbol: target.symbol,
      expiry: target.expiry,
      strike: target.strike,
      optionType: target.optionType,
      ltp: pkt.readInt32BE(4) / divisor,
      broker: "zerodha",
      receivedAt,
    };

    if (packetLength === 32) {
      const ts = pkt.readUInt32BE(28);
      if (ts > 0) tick.exchangeTimestamp = new Date(ts * 1000).toISOString();
    } else if (packetLength >= 44) {
      tick.volume = pkt.readUInt32BE(16);
      if (packetLength >= 184) {
        tick.oi = pkt.readUInt32BE(48);
        const ts = pkt.readUInt32BE(60);
        if (ts > 0) tick.exchangeTimestamp = new Date(ts * 1000).toISOString();

        // Depth starts at byte 64: 5 buy entries (12B each), then 5 sell entries (12B each)
        const bidQty = pkt.readUInt32BE(64);
        const bidPrice = pkt.readInt32BE(68) / divisor;
        if (bidQty > 0 || bidPrice > 0) tick.bid = bidPrice;

        const askQty = pkt.readUInt32BE(124);
        const askPrice = pkt.readInt32BE(128) / divisor;
        if (askQty > 0 || askPrice > 0) tick.ask = askPrice;
      }
    }

    ticks.push(tick);
  }

  return ticks;
}

export class ZerodhaMarketFeed implements MarketFeed {
  public readonly isMock = false;
  public readonly optionBatchSize = 500;

  private readonly apiKey: string;
  private readonly accessToken: string;
  private readonly wsBaseUrl: string;
  private readonly mode: "ltp" | "quote" | "full";
  private readonly onTick: ZerodhaTickCallback;
  private readonly onError?: (error: Error) => void;
  private readonly reconnect: boolean;
  private readonly reconnectDelayMs: number;

  private socket: WebSocket | null = null;
  private manuallyClosed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly targetsByMarketId = new Map<string, OptionTarget>();
  private readonly targetsByToken = new Map<string, OptionTarget>();

  constructor(session: BrokerSession, options: ZerodhaFeedOptions = {}) {
    const resolved = this.resolveCredentials(session, options.apiKey);
    this.apiKey = resolved.apiKey;
    this.accessToken = resolved.accessToken;
    this.wsBaseUrl = options.wsUrl ?? DEFAULT_WS_URL;
    this.mode = options.mode ?? "full";
    this.onTick = options.onTick ?? ((tick) => marketGateway.publishTick(tick));
    this.onError = options.onError;
    this.reconnect = options.reconnect ?? true;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 3000;
  }

  private resolveCredentials(
    session: BrokerSession,
    explicitApiKey?: string,
  ): { apiKey: string; accessToken: string } {
    if (explicitApiKey) {
      return { apiKey: explicitApiKey, accessToken: session.accessToken };
    }
    // Support combined "api_key:access_token" format if BrokerSession doesn't carry apiKey separately
    const sep = session.accessToken.indexOf(":");
    if (sep > 0) {
      return {
        apiKey: session.accessToken.slice(0, sep),
        accessToken: session.accessToken.slice(sep + 1),
      };
    }
    throw new Error(
      "Zerodha API key is required to open Kite Ticker WebSocket. Provide apiKey via connect() or options.",
    );
  }

  async connect(): Promise<void> {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    this.manuallyClosed = false;
    await this.openSocket();
  }

  private openSocket(): Promise<void> {
    const url = new URL(this.wsBaseUrl);
    url.searchParams.set("api_key", this.apiKey);
    url.searchParams.set("access_token", this.accessToken);

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url.toString());
      this.socket = ws;

      ws.on("open", () => {
        settled = true;
        // Re-subscribe active targets after reconnect
        if (this.targetsByToken.size > 0) {
          this.sendSubscribe(Array.from(this.targetsByToken.values()));
        }
        resolve();
      });

      ws.on("message", (data, isBinary) => {
        if (!isBinary) return;
        const buffer = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data);
        const ticks = parseZerodhaPacketBuffer(buffer, this.targetsByToken);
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
          reject(new Error("Zerodha WebSocket closed before opening"));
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
    const tokens = targets
      .map((t) => Number(t.brokerToken))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (tokens.length === 0) return;

    this.socket.send(JSON.stringify({ a: "subscribe", v: tokens }));
    this.socket.send(JSON.stringify({ a: "mode", v: [this.mode, tokens] }));
  }

  async subscribeOptions(targets: OptionTarget[]): Promise<string[]> {
    const accepted: OptionTarget[] = [];
    for (const target of targets) {
      const tokenNum = Number(target.brokerToken);
      if (!Number.isInteger(tokenNum) || tokenNum <= 0) continue;
      this.targetsByMarketId.set(target.marketId, target);
      this.targetsByToken.set(String(tokenNum), target);
      accepted.push(target);
    }

    for (let i = 0; i < accepted.length; i += this.optionBatchSize) {
      this.sendSubscribe(accepted.slice(i, i + this.optionBatchSize));
    }

    return accepted.map((t) => t.marketId);
  }

  async unsubscribeOptions(marketIds: string[]): Promise<void> {
    const tokens: number[] = [];
    for (const marketId of marketIds) {
      const target = this.targetsByMarketId.get(marketId);
      if (!target) continue;
      this.targetsByMarketId.delete(marketId);
      const tokenNum = Number(target.brokerToken);
      if (Number.isInteger(tokenNum) && tokenNum > 0) {
        this.targetsByToken.delete(String(tokenNum));
        tokens.push(tokenNum);
      }
    }

    if (tokens.length > 0 && this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ a: "unsubscribe", v: tokens }));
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
