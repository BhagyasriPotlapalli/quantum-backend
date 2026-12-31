import WebSocket from "ws";
import { marketGateway } from "../../../socket/socket.js";
import type { OptionTick } from "../../../services/optionChainService.js";
import type { BrokerSession, MarketFeed, OptionTarget } from "../types.js";

export type DhanTickCallback = (tick: Omit<OptionTick, "sequence">) => void;

export interface DhanFeedOptions {
  wsUrl?: string;
  mode?: "ticker" | "quote" | "full";
  onTick?: DhanTickCallback;
  onError?: (error: Error) => void;
  reconnect?: boolean;
  reconnectDelayMs?: number;
}

const DEFAULT_WS_URL = "wss://api-feed.dhan.co";

const REQUEST_CODES = {
  ticker: { sub: 15, unsub: 16 },
  quote: { sub: 17, unsub: 18 },
  full: { sub: 21, unsub: 22 },
} as const;

const SEGMENT_MAP: Record<string, string> = {
  IDX_I: "IDX_I",
  NSE: "NSE_EQ",
  NSE_EQ: "NSE_EQ",
  NFO: "NSE_FNO",
  NSE_FNO: "NSE_FNO",
  CDS: "NSE_CURRENCY",
  NSE_CURRENCY: "NSE_CURRENCY",
  BSE: "BSE_EQ",
  BSE_EQ: "BSE_EQ",
  BFO: "BSE_FNO",
  BSE_FNO: "BSE_FNO",
  BCD: "BSE_CURRENCY",
  BSE_CURRENCY: "BSE_CURRENCY",
  MCX: "MCX_COMM",
  MCX_COMM: "MCX_COMM",
};

function normalizeDhanSegment(segment: string): string {
  const key = segment.trim().toUpperCase();
  return SEGMENT_MAP[key] ?? key;
}

function roundPrice(value: number): number {
  return Math.round(value * 100) / 100;
}

export function parseDhanPacketBuffer(
  buffer: Buffer,
  targetsByToken: ReadonlyMap<string, OptionTarget>,
  receivedAt = new Date().toISOString(),
): Array<Omit<OptionTick, "sequence">> {
  if (buffer.length < 8) return [];

  const ticks: Array<Omit<OptionTick, "sequence">> = [];
  let offset = 0;

  while (offset + 8 <= buffer.length) {
    const code = buffer.readUInt8(offset);
    const messageLength = buffer.readUInt16LE(offset + 1);
    const securityId = buffer.readInt32LE(offset + 4);

    if (messageLength < 8 || offset + messageLength > buffer.length) break;

    const pkt = buffer.subarray(offset, offset + messageLength);
    offset += messageLength;

    // 50 = server disconnect packet
    if (code === 50) break;

    const target = targetsByToken.get(String(securityId));
    if (!target) continue;

    const base: Omit<OptionTick, "sequence"> = {
      marketId: target.marketId,
      symbol: target.symbol,
      expiry: target.expiry,
      strike: target.strike,
      optionType: target.optionType,
      broker: "dhan",
      receivedAt,
    };

    if (code === 2 && pkt.length >= 16) {
      base.ltp = roundPrice(pkt.readFloatLE(8));
      const ltt = pkt.readUInt32LE(12);
      if (ltt > 0) base.exchangeTimestamp = new Date(ltt * 1000).toISOString();
      ticks.push(base);
    } else if (code === 5 && pkt.length >= 12) {
      base.oi = pkt.readInt32LE(8);
      ticks.push(base);
    } else if (code === 4 && pkt.length >= 50) {
      base.ltp = roundPrice(pkt.readFloatLE(8));
      const ltt = pkt.readUInt32LE(14);
      if (ltt > 0) base.exchangeTimestamp = new Date(ltt * 1000).toISOString();
      base.volume = pkt.readInt32LE(22);
      ticks.push(base);
    } else if (code === 8 && pkt.length >= 62) {
      base.ltp = roundPrice(pkt.readFloatLE(8));
      const ltt = pkt.readUInt32LE(14);
      if (ltt > 0) base.exchangeTimestamp = new Date(ltt * 1000).toISOString();
      base.volume = pkt.readInt32LE(22);
      base.oi = pkt.readInt32LE(34);
      if (pkt.length >= 82) {
        const bidQty = pkt.readInt32LE(62);
        const askQty = pkt.readInt32LE(66);
        const bidPrice = roundPrice(pkt.readFloatLE(74));
        const askPrice = roundPrice(pkt.readFloatLE(78));
        if (bidQty > 0 || bidPrice > 0) base.bid = bidPrice;
        if (askQty > 0 || askPrice > 0) base.ask = askPrice;
      }
      ticks.push(base);
    }
  }

  return ticks;
}

export class DhanMarketFeed implements MarketFeed {
  public readonly isMock = false;
  // DhanHQ allows up to 100 instruments per subscribe frame
  public readonly optionBatchSize = 100;

  private readonly clientId: string;
  private readonly accessToken: string;
  private readonly wsBaseUrl: string;
  private readonly mode: "ticker" | "quote" | "full";
  private readonly onTick: DhanTickCallback;
  private readonly onError?: (error: Error) => void;
  private readonly reconnect: boolean;
  private readonly reconnectDelayMs: number;

  private socket: WebSocket | null = null;
  private manuallyClosed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly targetsByMarketId = new Map<string, OptionTarget>();
  private readonly targetsByToken = new Map<string, OptionTarget>();

  constructor(session: BrokerSession, options: DhanFeedOptions = {}) {
    this.clientId = session.brokerClientId;
    this.accessToken = session.accessToken;
    this.wsBaseUrl = options.wsUrl ?? DEFAULT_WS_URL;
    this.mode = options.mode ?? "full";
    this.onTick = options.onTick ?? ((tick) => marketGateway.publishTick(tick));
    this.onError = options.onError;
    this.reconnect = options.reconnect ?? true;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 3000;
  }

  async connect(): Promise<void> {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    this.manuallyClosed = false;
    await this.openSocket();
  }

  private openSocket(): Promise<void> {
    const url = new URL(this.wsBaseUrl);
    url.searchParams.set("version", "2");
    url.searchParams.set("token", this.accessToken);
    url.searchParams.set("clientId", this.clientId);
    url.searchParams.set("authType", "2");

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url.toString());
      this.socket = ws;

      ws.on("open", () => {
        settled = true;
        if (this.targetsByToken.size > 0) {
          this.sendTargets(Array.from(this.targetsByToken.values()), REQUEST_CODES[this.mode].sub);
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
        const ticks = parseDhanPacketBuffer(buffer, this.targetsByToken);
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
          reject(new Error("DhanHQ WebSocket closed before opening"));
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

  private sendTargets(targets: OptionTarget[], requestCode: number): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < targets.length; i += this.optionBatchSize) {
      const batch = targets.slice(i, i + this.optionBatchSize);
      this.socket.send(
        JSON.stringify({
          RequestCode: requestCode,
          InstrumentCount: batch.length,
          InstrumentList: batch.map((t) => ({
            ExchangeSegment: normalizeDhanSegment(t.exchangeSegment),
            SecurityId: t.brokerToken,
          })),
        }),
      );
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
      this.sendTargets(accepted, REQUEST_CODES[this.mode].sub);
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
    if (removed.length > 0) {
      this.sendTargets(removed, REQUEST_CODES[this.mode].unsub);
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
