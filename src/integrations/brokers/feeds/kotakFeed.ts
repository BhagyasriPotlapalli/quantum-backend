import WebSocket from "ws";
import { marketGateway } from "../../../socket/socket.js";
import type { OptionTick } from "../../../services/optionChainService.js";
import type { BrokerSession, MarketFeed, OptionTarget } from "../types.js";

export type KotakTickCallback = (tick: Omit<OptionTick, "sequence">) => void;

export interface KotakFeedOptions {
  sid?: string;
  wsUrl?: string;
  channelNum?: number;
  mode?: "scrips" | "depth";
  onTick?: KotakTickCallback;
  onError?: (error: Error) => void;
  reconnect?: boolean;
  reconnectDelayMs?: number;
}

const DEFAULT_WS_URL = "wss://mlhsm.kotaksecurities.com";

const SEGMENT_MAP: Record<string, string> = {
  NSE: "nse_cm",
  NSE_EQ: "nse_cm",
  NSE_CM: "nse_cm",
  NFO: "nse_fo",
  NSE_FNO: "nse_fo",
  NSE_FO: "nse_fo",
  BSE: "bse_cm",
  BSE_EQ: "bse_cm",
  BSE_CM: "bse_cm",
  BFO: "bse_fo",
  BSE_FNO: "bse_fo",
  BSE_FO: "bse_fo",
  CDS: "cde_fo",
  NSE_CURRENCY: "cde_fo",
  CDE_FO: "cde_fo",
  MCX: "mcx_fo",
  MCX_COMM: "mcx_fo",
  MCX_FO: "mcx_fo",
};

function normalizeKotakSegment(segment: string): string {
  const key = segment.trim().toUpperCase();
  return SEGMENT_MAP[key] ?? segment.trim().toLowerCase();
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
    const asNum = Number(value);
    if (Number.isFinite(asNum) && asNum > 0) {
      const ms = asNum > 1e12 ? asNum : asNum * 1000;
      return new Date(ms).toISOString();
    }
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return undefined;
}

export function parseKotakMessage(
  raw: string,
  targetsByToken: ReadonlyMap<string, OptionTarget>,
  receivedAt = new Date().toISOString(),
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

  const ticks: Array<Omit<OptionTick, "sequence">> = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const tokenRaw = row.tk ?? row.token ?? row.instrument_token ?? row.exchange_token;
    if (tokenRaw === undefined || tokenRaw === null) continue;

    const target = targetsByToken.get(String(tokenRaw).trim());
    if (!target) continue;

    const tick: Omit<OptionTick, "sequence"> = {
      marketId: target.marketId,
      symbol: target.symbol,
      expiry: target.expiry,
      strike: target.strike,
      optionType: target.optionType,
      broker: "kotak",
      receivedAt,
    };

    const ltp = toFiniteNumber(row.ltp ?? row.last_price ?? row.lp);
    if (ltp !== undefined) tick.ltp = ltp;

    const volume = toFiniteNumber(row.v ?? row.volume ?? row.vol);
    if (volume !== undefined) tick.volume = volume;

    const oi = toFiniteNumber(row.oi ?? row.open_interest);
    if (oi !== undefined) tick.oi = oi;

    const bid = toFiniteNumber(row.bp ?? row.bp1 ?? row.bid ?? row.best_bid);
    if (bid !== undefined) tick.bid = bid;

    const ask = toFiniteNumber(row.sp ?? row.sp1 ?? row.ask ?? row.best_ask);
    if (ask !== undefined) tick.ask = ask;

    const exchangeTimestamp = parseTimestamp(row.ltt ?? row.ft ?? row.timestamp);
    if (exchangeTimestamp) tick.exchangeTimestamp = exchangeTimestamp;

    // Only emit when at least one market field is present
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

export class KotakMarketFeed implements MarketFeed {
  public readonly isMock = false;
  public readonly optionBatchSize = 100;

  private readonly accessToken: string;
  private readonly sid: string;
  private readonly wsUrl: string;
  private readonly channelNum: number;
  private readonly mode: "scrips" | "depth";
  private readonly onTick: KotakTickCallback;
  private readonly onError?: (error: Error) => void;
  private readonly reconnect: boolean;
  private readonly reconnectDelayMs: number;

  private socket: WebSocket | null = null;
  private manuallyClosed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly targetsByMarketId = new Map<string, OptionTarget>();
  private readonly targetsByToken = new Map<string, OptionTarget>();

  constructor(session: BrokerSession, options: KotakFeedOptions = {}) {
    const resolved = this.resolveCredentials(session, options.sid);
    this.accessToken = resolved.accessToken;
    this.sid = resolved.sid;
    this.wsUrl = (options.wsUrl ?? process.env.KOTAK_WS_URL ?? DEFAULT_WS_URL).trim();
    this.channelNum = options.channelNum ?? 1;
    this.mode = options.mode ?? "scrips";
    this.onTick = options.onTick ?? ((tick) => marketGateway.publishTick(tick));
    this.onError = options.onError;
    this.reconnect = options.reconnect ?? true;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 3000;
  }

  private resolveCredentials(
    session: BrokerSession,
    explicitSid?: string,
  ): { accessToken: string; sid: string } {
    if (explicitSid) {
      return { accessToken: session.accessToken, sid: explicitSid };
    }
    // Support combined "token:sid" format when BrokerSession does not carry sid separately
    const sep = session.accessToken.indexOf(":");
    if (sep > 0) {
      return {
        accessToken: session.accessToken.slice(0, sep),
        sid: session.accessToken.slice(sep + 1),
      };
    }
    throw new Error(
      "Kotak Neo session sid is required to open the HSM WebSocket. Provide sid via connect() or options.",
    );
  }

  async connect(): Promise<void> {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) return;
    this.manuallyClosed = false;
    await this.openSocket();
  }

  private openSocket(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.wsUrl);
      this.socket = ws;

      ws.on("open", () => {
        settled = true;
        ws.send(
          JSON.stringify({
            type: "cn",
            Authorization: this.accessToken,
            Sid: this.sid,
            src: "WEB",
          }),
        );
        if (this.targetsByToken.size > 0) {
          this.sendScrips(
            this.mode === "depth" ? "dps" : "mws",
            Array.from(this.targetsByToken.values()),
          );
        }
        resolve();
      });

      ws.on("message", (data, isBinary) => {
        if (isBinary) return;
        const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
        const ticks = parseKotakMessage(text, this.targetsByToken);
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
          reject(new Error("Kotak Neo WebSocket closed before opening"));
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

  private sendScrips(type: "mws" | "dps" | "mwu" | "dpu", targets: OptionTarget[]): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < targets.length; i += this.optionBatchSize) {
      const batch = targets.slice(i, i + this.optionBatchSize);
      const scrips = batch
        .map((t) => `${normalizeKotakSegment(t.exchangeSegment)}|${t.brokerToken.trim()}`)
        .join("&");
      this.socket.send(
        JSON.stringify({
          type,
          scrips,
          channelnum: this.channelNum,
        }),
      );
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
      this.sendScrips(this.mode === "depth" ? "dps" : "mws", accepted);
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
      this.sendScrips(this.mode === "depth" ? "dpu" : "mwu", removed);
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
