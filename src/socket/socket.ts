import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import { env } from "../config/db.js";
import { type AuthenticatedContext, validateActiveSession } from "../middleware/authMiddleware.js";
import { OptionChainStore, type OptionTick } from "../services/optionChainService.js";
import { wsClientMessageSchema, type WsServerMessage } from "./types.js";

interface ClientConnection {
  id: string;
  socket: WebSocket;
  auth: AuthenticatedContext | null;
  subscriptions: Map<string, string>;
  authTimer: NodeJS.Timeout | null;
  alive: boolean;
}

class MarketSocketGateway {
  private readonly connections = new Map<string, ClientConnection>();
  private readonly userCounts = new Map<string, number>();
  private readonly chainSubscribers = new Map<string, Set<ClientConnection>>();
  public readonly store = new OptionChainStore();
  private flushTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  start(): void {
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => this.flushDeltas(), env.OPTION_CHAIN_FLUSH_MS);
      this.flushTimer.unref();
    }
    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => this.heartbeat(), env.WS_HEARTBEAT_INTERVAL_MS);
      this.heartbeatTimer.unref();
    }
  }

  stop(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const conn of this.connections.values()) {
      if (conn.authTimer) clearTimeout(conn.authTimer);
      conn.socket.close(1001, "Server shutting down");
    }
    this.connections.clear();
    this.userCounts.clear();
    this.chainSubscribers.clear();
  }

  publishTick(tick: Omit<OptionTick, "sequence">): void {
    this.store.upsert(tick);
  }

  register(socket: WebSocket): void {
    const conn: ClientConnection = {
      id: randomUUID(),
      socket,
      auth: null,
      subscriptions: new Map(),
      authTimer: null,
      alive: true,
    };
    this.connections.set(conn.id, conn);

    conn.authTimer = setTimeout(() => {
      if (!conn.auth) {
        this.send(conn, {
          type: "error",
          code: "AUTH_TIMEOUT",
          message: "Authenticate within the allowed window",
        });
        socket.close(4001, "Auth timeout");
      }
    }, env.WS_AUTH_TIMEOUT_MS);

    socket.on("pong", () => {
      conn.alive = true;
    });

    socket.on("message", (raw) => {
      const size = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(raw.toString());
      if (size > env.WS_MAX_MESSAGE_BYTES) {
        this.send(conn, {
          type: "error",
          code: "MESSAGE_TOO_LARGE",
          message: "Message exceeds configured maximum size",
        });
        socket.close(1009, "Message too large");
        return;
      }
      void this.handleMessage(conn, raw.toString("utf8"));
    });

    socket.on("close", () => this.cleanup(conn));
    socket.on("error", () => this.cleanup(conn));
  }

  private async handleMessage(conn: ClientConnection, rawText: string): Promise<void> {
    let json: unknown;
    try {
      json = JSON.parse(rawText);
    } catch {
      this.send(conn, { type: "error", code: "INVALID_JSON", message: "Malformed JSON payload" });
      return;
    }

    const parsed = wsClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      this.send(conn, {
        type: "error",
        code: "INVALID_MESSAGE",
        message: "Unsupported or invalid WebSocket message",
      });
      return;
    }

    const message = parsed.data;

    if (message.type === "auth") {
      try {
        const auth = await validateActiveSession(message.token);
        const currentCount = this.userCounts.get(auth.userId) ?? 0;
        if (currentCount >= env.WS_MAX_CONNECTIONS_PER_USER) {
          this.send(conn, {
            type: "error",
            code: "TOO_MANY_CONNECTIONS",
            message: "Maximum concurrent WebSocket connections reached",
          });
          conn.socket.close(4003, "Too many connections");
          return;
        }
        if (conn.authTimer) {
          clearTimeout(conn.authTimer);
          conn.authTimer = null;
        }
        conn.auth = auth;
        this.userCounts.set(auth.userId, currentCount + 1);
        this.send(conn, { type: "authenticated", user_id: auth.userId });
      } catch {
        this.send(conn, { type: "error", code: "INVALID_TOKEN", message: "Authentication failed" });
        conn.socket.close(4001, "Unauthorized");
      }
      return;
    }

    if (message.type === "ping") {
      this.send(conn, {
        type: "pong",
        ...(message.request_id ? { request_id: message.request_id } : {}),
        server_time: new Date().toISOString(),
      });
      return;
    }

    if (!conn.auth) {
      this.send(conn, {
        type: "error",
        code: "UNAUTHORIZED",
        message: "Authenticate before subscribing",
        ...(message.request_id ? { request_id: message.request_id } : {}),
      });
      return;
    }

    if (message.type === "subscribe_chain") {
      if (conn.subscriptions.size >= env.WS_MAX_SUBSCRIPTIONS_PER_CONNECTION) {
        this.send(conn, {
          type: "error",
          code: "SUBSCRIPTION_LIMIT",
          message: "Maximum subscriptions per connection reached",
          ...(message.request_id ? { request_id: message.request_id } : {}),
        });
        return;
      }

      const symbol = message.symbol.toUpperCase();
      const chainKey = `${symbol}:${message.expiry}`;
      const subscriptionId = randomUUID().replaceAll("-", "");
      conn.subscriptions.set(subscriptionId, chainKey);

      let subs = this.chainSubscribers.get(chainKey);
      if (!subs) {
        subs = new Set();
        this.chainSubscribers.set(chainKey, subs);
      }
      subs.add(conn);

      this.send(conn, {
        type: "chain_snapshot",
        subscription_id: subscriptionId,
        symbol,
        expiry: message.expiry,
        ticks: this.store.snapshot(symbol, message.expiry),
        ...(message.request_id ? { request_id: message.request_id } : {}),
      });
      return;
    }

    if (message.type === "unsubscribe_chain") {
      const chainKey = conn.subscriptions.get(message.subscription_id);
      if (chainKey) {
        conn.subscriptions.delete(message.subscription_id);
        const stillWatching = Array.from(conn.subscriptions.values()).includes(chainKey);
        if (!stillWatching) {
          const subs = this.chainSubscribers.get(chainKey);
          subs?.delete(conn);
          if (subs && subs.size === 0) {
            this.chainSubscribers.delete(chainKey);
          }
        }
      }
      this.send(conn, {
        type: "unsubscribed",
        subscription_id: message.subscription_id,
        ...(message.request_id ? { request_id: message.request_id } : {}),
      });
    }
  }

  private flushDeltas(): void {
    const dirty = this.store.drainDirty();
    if (dirty.size === 0) return;

    for (const [chainKey, ticks] of dirty.entries()) {
      const subs = this.chainSubscribers.get(chainKey);
      if (!subs || subs.size === 0) continue;
      const [symbol = "", expiry = ""] = chainKey.split(":");
      const serialized = JSON.stringify({
        type: "chain_delta",
        symbol,
        expiry,
        ticks,
      } satisfies WsServerMessage);

      for (const conn of subs) {
        if (conn.socket.readyState === conn.socket.OPEN) {
          conn.socket.send(serialized);
        }
      }
    }
  }

  private heartbeat(): void {
    for (const conn of this.connections.values()) {
      if (!conn.alive) {
        conn.socket.terminate();
        this.cleanup(conn);
        continue;
      }
      conn.alive = false;
      if (conn.socket.readyState === conn.socket.OPEN) {
        conn.socket.ping();
      }
    }
  }

  private cleanup(conn: ClientConnection): void {
    if (!this.connections.has(conn.id)) return;
    this.connections.delete(conn.id);
    if (conn.authTimer) {
      clearTimeout(conn.authTimer);
      conn.authTimer = null;
    }
    if (conn.auth) {
      const next = (this.userCounts.get(conn.auth.userId) ?? 1) - 1;
      if (next <= 0) {
        this.userCounts.delete(conn.auth.userId);
      } else {
        this.userCounts.set(conn.auth.userId, next);
      }
    }
    for (const chainKey of new Set(conn.subscriptions.values())) {
      const subs = this.chainSubscribers.get(chainKey);
      subs?.delete(conn);
      if (subs && subs.size === 0) {
        this.chainSubscribers.delete(chainKey);
      }
    }
    conn.subscriptions.clear();
  }

  private send(conn: ClientConnection, message: WsServerMessage): void {
    if (conn.socket.readyState === conn.socket.OPEN) {
      conn.socket.send(JSON.stringify(message));
    }
  }
}

export const marketGateway = new MarketSocketGateway();
