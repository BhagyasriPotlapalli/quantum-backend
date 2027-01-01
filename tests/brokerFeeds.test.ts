import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AshlarAdapter } from "../src/integrations/brokers/adapters/ashlar.js";
import { DhanAdapter } from "../src/integrations/brokers/adapters/dhan.js";
import { KotakAdapter } from "../src/integrations/brokers/adapters/kotak.js";
import { ZerodhaAdapter } from "../src/integrations/brokers/adapters/zerodha.js";
import {
  AshlarMarketFeed,
  parseAshlarXtsEvent,
} from "../src/integrations/brokers/feeds/ashlarFeed.js";
import {
  DhanMarketFeed,
  parseDhanPacketBuffer,
} from "../src/integrations/brokers/feeds/dhanFeed.js";
import {
  KotakMarketFeed,
  parseKotakMessage,
} from "../src/integrations/brokers/feeds/kotakFeed.js";
import {
  parseZerodhaPacketBuffer,
  ZerodhaMarketFeed,
} from "../src/integrations/brokers/feeds/zerodhaFeed.js";
import type { OptionTick } from "../src/services/optionChainService.js";
import type { BrokerSession, OptionTarget } from "../src/integrations/brokers/types.js";

const SAMPLE_TARGET: OptionTarget = {
  marketId: "NIFTY:2026-12-31:24000:CE",
  symbol: "NIFTY",
  expiry: "2026-12-31",
  strike: "24000",
  optionType: "CE",
  brokerToken: "123456",
  exchangeSegment: "NFO",
};

const SAMPLE_SESSION: BrokerSession = {
  brokerAccountId: "acct-1",
  broker: "zerodha",
  brokerClientId: "AB1234",
  accessToken: "test-token",
  sessionGeneration: 1,
  expiresAt: new Date(Date.now() + 3_600_000),
};

function buildZerodhaFullFrame(
  token: number,
  ltpPaise: number,
  volume: number,
  oi: number,
  epochSec: number,
  bidPaise: number,
  askPaise: number,
): Buffer {
  const pkt = Buffer.alloc(184);
  pkt.writeUInt32BE(token, 0);
  pkt.writeInt32BE(ltpPaise, 4);
  pkt.writeUInt32BE(volume, 16);
  pkt.writeUInt32BE(oi, 48);
  pkt.writeUInt32BE(epochSec, 60);
  // Best bid (entry 0 at offset 64)
  pkt.writeUInt32BE(50, 64);
  pkt.writeInt32BE(bidPaise, 68);
  // Best ask (entry 5 at offset 124)
  pkt.writeUInt32BE(75, 124);
  pkt.writeInt32BE(askPaise, 128);

  const header = Buffer.alloc(4);
  header.writeUInt16BE(1, 0);
  header.writeUInt16BE(pkt.length, 2);
  return Buffer.concat([header, pkt]);
}

function buildDhanFullFrame(
  securityId: number,
  ltp: number,
  ltt: number,
  volume: number,
  oi: number,
  bid: number,
  ask: number,
): Buffer {
  const pkt = Buffer.alloc(162);
  pkt.writeUInt8(8, 0);
  pkt.writeUInt16LE(162, 1);
  pkt.writeUInt8(2, 3);
  pkt.writeInt32LE(securityId, 4);
  pkt.writeFloatLE(ltp, 8);
  pkt.writeUInt32LE(ltt, 14);
  pkt.writeInt32LE(volume, 22);
  pkt.writeInt32LE(oi, 34);
  pkt.writeInt32LE(100, 62);
  pkt.writeInt32LE(120, 66);
  pkt.writeFloatLE(bid, 74);
  pkt.writeFloatLE(ask, 78);
  return pkt;
}

function startWsServer(): Promise<{ wss: WebSocketServer; url: string }> {
  return new Promise((resolve) => {
    const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    wss.once("listening", () => {
      const addr = wss.address() as AddressInfo;
      resolve({ wss, url: `ws://127.0.0.1:${addr.port}` });
    });
  });
}

function waitFor<T>(fn: (resolve: (val: T) => void) => void, timeoutMs = 2000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for event")), timeoutMs);
    fn((val) => {
      clearTimeout(timer);
      resolve(val);
    });
  });
}

describe("Broker WebSocket feeds", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses Zerodha heartbeat, LTP, full, and CDS binary frames", () => {
    const targets = new Map<string, OptionTarget>([
      ["123456", SAMPLE_TARGET],
      ["999", { ...SAMPLE_TARGET, marketId: "USDINR:CE", brokerToken: "999", exchangeSegment: "CDS" }],
    ]);

    expect(parseZerodhaPacketBuffer(Buffer.from([0x01]), targets)).toEqual([]);

    // 8-byte LTP packet for CDS (divisor 10,000,000)
    const ltpPkt = Buffer.alloc(12);
    ltpPkt.writeUInt16BE(1, 0);
    ltpPkt.writeUInt16BE(8, 2);
    ltpPkt.writeUInt32BE(999, 4);
    ltpPkt.writeInt32BE(842500000, 8);
    expect(parseZerodhaPacketBuffer(ltpPkt, targets, "2026-12-30T10:00:00.000Z")).toEqual([
      expect.objectContaining({
        marketId: "USDINR:CE",
        ltp: 84.25,
        broker: "zerodha",
      }),
    ]);

    // 184-byte Full packet for NFO (divisor 100)
    const epoch = 1798624800;
    const full = buildZerodhaFullFrame(123456, 15250, 4200, 98000, epoch, 15200, 15300);
    const ticks = parseZerodhaPacketBuffer(full, targets, "2026-12-30T10:00:00.000Z");
    expect(ticks).toEqual([
      {
        marketId: SAMPLE_TARGET.marketId,
        symbol: "NIFTY",
        expiry: "2026-12-31",
        strike: "24000",
        optionType: "CE",
        ltp: 152.5,
        volume: 4200,
        oi: 98000,
        bid: 152,
        ask: 153,
        exchangeTimestamp: new Date(epoch * 1000).toISOString(),
        broker: "zerodha",
        receivedAt: "2026-12-30T10:00:00.000Z",
      },
    ]);
  });

  it("parses DhanHQ v2 ticker, OI, quote, full, and disconnect frames", () => {
    const targets = new Map<string, OptionTarget>([["123456", SAMPLE_TARGET]]);

    const ticker = Buffer.alloc(16);
    ticker.writeUInt8(2, 0);
    ticker.writeUInt16LE(16, 1);
    ticker.writeInt32LE(123456, 4);
    ticker.writeFloatLE(149.75, 8);
    ticker.writeUInt32LE(1798624800, 12);
    expect(parseDhanPacketBuffer(ticker, targets)[0]).toMatchObject({
      ltp: 149.75,
      broker: "dhan",
    });

    const oiPkt = Buffer.alloc(12);
    oiPkt.writeUInt8(5, 0);
    oiPkt.writeUInt16LE(12, 1);
    oiPkt.writeInt32LE(123456, 4);
    oiPkt.writeInt32LE(250000, 8);
    expect(parseDhanPacketBuffer(oiPkt, targets)[0]).toMatchObject({
      oi: 250000,
      broker: "dhan",
    });

    const full = buildDhanFullFrame(123456, 152.5, 1798624800, 3100, 88000, 152.1, 152.9);
    expect(parseDhanPacketBuffer(full, targets)[0]).toMatchObject({
      ltp: 152.5,
      volume: 3100,
      oi: 88000,
      bid: 152.1,
      ask: 152.9,
      broker: "dhan",
    });

    const disconnect = Buffer.alloc(10);
    disconnect.writeUInt8(50, 0);
    disconnect.writeUInt16LE(10, 1);
    expect(parseDhanPacketBuffer(disconnect, targets)).toEqual([]);
  });

  it("exchanges Zerodha request_token with SHA-256 checksum in connect()", async () => {
    const expectedChecksum = createHash("sha256").update("k1r1s1").digest("hex");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "success",
          data: { user_id: "ZR001", access_token: "acc-123" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const adapter = new ZerodhaAdapter();
    const grant = await adapter.connect(
      { api_key: "k1", api_secret: "s1" },
      { request_token: "r1" },
    );

    expect(grant.brokerClientId).toBe("ZR001");
    expect(grant.accessToken).toBe("acc-123");
    const body = String(fetchSpy.mock.calls[0]?.[1]?.body ?? "");
    expect(body).toContain(`checksum=${expectedChecksum}`);
  });

  it("streams Zerodha ticks over WebSocket and cleans up on disconnect", async () => {
    const { wss, url } = await startWsServer();
    const receivedMessages: unknown[] = [];
    let connectedUrl = "";

    wss.on("connection", (ws, req) => {
      connectedUrl = req.url ?? "";
      ws.on("message", (msg) => {
        const parsed = JSON.parse(msg.toString());
        receivedMessages.push(parsed);
        if (parsed.a === "mode") {
          ws.send(buildZerodhaFullFrame(123456, 15000, 1000, 5000, 1798624800, 14950, 15050));
        }
      });
    });

    const gotTick = waitFor<Omit<OptionTick, "sequence">>((resolve) => {
      const feed = new ZerodhaMarketFeed(SAMPLE_SESSION, {
        apiKey: "my-key",
        wsUrl: url,
        reconnect: false,
        onTick: (tick) => resolve(tick),
      });
      void (async () => {
        await feed.connect();
        await feed.subscribeOptions([SAMPLE_TARGET]);
        // Keep reference for cleanup below via global var avoided
        setTimeout(() => void feed.disconnect(), 50);
      })();
    });

    const tick = await gotTick;
    expect(connectedUrl).toContain("api_key=my-key");
    expect(connectedUrl).toContain("access_token=test-token");
    expect(receivedMessages).toEqual([
      { a: "subscribe", v: [123456] },
      { a: "mode", v: ["full", [123456]] },
    ]);
    expect(tick).toMatchObject({ ltp: 150, volume: 1000, oi: 5000, bid: 149.5, ask: 150.5 });

    await new Promise<void>((resolve) => wss.close(() => resolve()));
  });

  it("streams DhanHQ v2 ticks over WebSocket", async () => {
    const { wss, url } = await startWsServer();
    let connectedUrl = "";
    const messages: unknown[] = [];

    wss.on("connection", (ws, req) => {
      connectedUrl = req.url ?? "";
      ws.on("message", (msg) => {
        const parsed = JSON.parse(msg.toString());
        messages.push(parsed);
        if (parsed.RequestCode === 21) {
          ws.send(buildDhanFullFrame(123456, 200.5, 1798624800, 500, 2000, 200.0, 201.0));
        }
      });
    });

    const dhanAdapter = new DhanAdapter();
    const grant = await dhanAdapter.connect({ client_id: "DH01", access_token: "dh-tok" });
    expect(grant.brokerClientId).toBe("DH01");

    const tick = await waitFor<Omit<OptionTick, "sequence">>((resolve) => {
      const feed = new DhanMarketFeed(
        { ...SAMPLE_SESSION, broker: "dhan", brokerClientId: "DH01", accessToken: "dh-tok" },
        { wsUrl: url, reconnect: false, onTick: (t) => resolve(t) },
      );
      void (async () => {
        await feed.connect();
        await feed.subscribeOptions([SAMPLE_TARGET]);
        setTimeout(() => void feed.disconnect(), 50);
      })();
    });

    expect(connectedUrl).toContain("version=2");
    expect(connectedUrl).toContain("token=dh-tok");
    expect(connectedUrl).toContain("clientId=DH01");
    expect(messages[0]).toEqual({
      RequestCode: 21,
      InstrumentCount: 1,
      InstrumentList: [{ ExchangeSegment: "NSE_FNO", SecurityId: "123456" }],
    });
    expect(tick).toMatchObject({ ltp: 200.5, volume: 500, oi: 2000, bid: 200, ask: 201 });

    await new Promise<void>((resolve) => wss.close(() => resolve()));
  });

  it("requires ASHLAR_WS_URL and supports both XTS Socket.IO and raw JSON modes", async () => {
    const adapter = new AshlarAdapter();
    const unconfigured = adapter.createMarketFeed(
      { ...SAMPLE_SESSION, broker: "ashlar" },
      { wsUrl: "" },
    );
    await expect(unconfigured.connect()).rejects.toThrow("ASHLAR_WS_URL is not configured");

    // 1. Test raw JSON WS mode
    const rawServer = await startWsServer();
    let authHeader = "";

    rawServer.wss.on("connection", (ws, req) => {
      authHeader = req.headers.authorization ?? "";
      ws.on("message", (msg) => {
        const parsed = JSON.parse(msg.toString());
        if (parsed.action === "subscribe") {
          ws.send(
            JSON.stringify({
              token: "123456",
              ltp: 175.25,
              oi: 45000,
              volume: 1200,
              bid: 175.0,
              ask: 175.5,
            }),
          );
        }
      });
    });

    const rawTick = await waitFor<Omit<OptionTick, "sequence">>((resolve) => {
      const feed = new AshlarMarketFeed(
        { ...SAMPLE_SESSION, broker: "ashlar", accessToken: "ash-tok" },
        { protocol: "raw", wsUrl: rawServer.url, reconnect: false, onTick: (t) => resolve(t) },
      );
      void (async () => {
        await feed.connect();
        await feed.subscribeOptions([SAMPLE_TARGET]);
        setTimeout(() => void feed.disconnect(), 50);
      })();
    });

    expect(authHeader).toBe("Bearer ash-tok");
    expect(rawTick).toMatchObject({
      marketId: SAMPLE_TARGET.marketId,
      ltp: 175.25,
      oi: 45000,
      volume: 1200,
      bid: 175,
      ask: 175.5,
      broker: "ashlar",
    });
    await new Promise<void>((resolve) => rawServer.wss.close(() => resolve()));

    // 2. Test XTS dual login + Socket.IO-over-WS + REST subscribe
    const targets = new Map<string, OptionTarget>([["123456", SAMPLE_TARGET]]);
    expect(
      parseAshlarXtsEvent(
        "1510-json-full",
        JSON.stringify({ ExchangeInstrumentID: 123456, OpenInterest: 64000 }),
        targets,
        "2027-01-01T10:00:00.000Z",
      ),
    ).toEqual([
      expect.objectContaining({
        marketId: SAMPLE_TARGET.marketId,
        oi: 64000,
        broker: "ashlar",
      }),
    ]);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ type: "success", result: { token: "md-tok", userID: "RO4444" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ type: "success", result: { token: "int-tok", userID: "RO4444" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValue(
        new Response(JSON.stringify({ type: "success" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const xtsGrant = await adapter.connect(
      {
        client_id: "RO4444",
        market_api_key: "mk",
        market_api_secret: "ms",
        interactive_api_key: "ik",
        interactive_api_secret: "is",
      },
      {
        market_data_base_url: "https://xts.example/apimarketdata",
        interactive_base_url: "https://xts.example/interactive",
      },
    );
    expect(xtsGrant.brokerClientId).toBe("RO4444");
    expect(xtsGrant.accessToken).toBe("md-tok");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe("https://xts.example/apimarketdata/auth/login");
    expect(String(fetchSpy.mock.calls[1]?.[0])).toBe("https://xts.example/interactive/user/session");

    const xtsServer = await startWsServer();
    let xtsUrl = "";
    const clientFrames: string[] = [];

    xtsServer.wss.on("connection", (ws, req) => {
      xtsUrl = req.url ?? "";
      ws.send('0{"sid":"abc","pingInterval":25000,"pingTimeout":20000}');
      ws.send("2");
      ws.on("message", (msg) => {
        const text = msg.toString();
        clientFrames.push(text);
        if (text === "40") {
          const eventPayload = JSON.stringify({
            ExchangeInstrumentID: 123456,
            Touchline: {
              LastTradedPrice: 212.5,
              TotalTradedQuantity: 8500,
              BidInfo: { Price: 212.2 },
              AskInfo: { Price: 212.8 },
            },
          });
          ws.send(`42${JSON.stringify(["1501-json-full", eventPayload])}`);
        }
      });
    });

    const xtsTick = await waitFor<Omit<OptionTick, "sequence">>((resolve) => {
      const feed = adapter.createMarketFeed(
        {
          ...SAMPLE_SESSION,
          broker: "ashlar",
          brokerAccountId: "ash-acct-1",
          brokerClientId: "RO4444",
          accessToken: "md-tok",
        },
        { wsUrl: xtsServer.url, reconnect: false, onTick: (t) => resolve(t) },
      );
      void (async () => {
        await feed.connect();
        await feed.subscribeOptions([SAMPLE_TARGET]);
        setTimeout(
          () =>
            void adapter.disconnect({
              ...SAMPLE_SESSION,
              broker: "ashlar",
              brokerAccountId: "ash-acct-1",
              brokerClientId: "RO4444",
              accessToken: "md-tok",
            }),
          80,
        );
      })();
    });

    expect(xtsUrl).toContain("token=md-tok");
    expect(xtsUrl).toContain("userID=RO4444");
    expect(xtsUrl).toContain("EIO=4");
    expect(clientFrames).toContain("40");
    expect(clientFrames).toContain("3");
    expect(String(fetchSpy.mock.calls[2]?.[0])).toBe(
      "https://xts.example/apimarketdata/instruments/subscription",
    );
    expect(xtsTick).toMatchObject({
      marketId: SAMPLE_TARGET.marketId,
      ltp: 212.5,
      volume: 8500,
      bid: 212.2,
      ask: 212.8,
      broker: "ashlar",
    });

    await new Promise<void>((resolve) => xtsServer.wss.close(() => resolve()));
  });

  it("completes Kotak Neo v2 TOTP+MPIN login and streams HSM ticks over WebSocket", async () => {
    const targets = new Map<string, OptionTarget>([["123456", SAMPLE_TARGET]]);
    expect(
      parseKotakMessage(
        JSON.stringify([{ tk: "123456", ltp: "180.5", v: 900, oi: 12000, bp: 180.0, sp: 181.0 }]),
        targets,
        "2027-01-01T10:00:00.000Z",
      ),
    ).toEqual([
      {
        marketId: SAMPLE_TARGET.marketId,
        symbol: "NIFTY",
        expiry: "2026-12-31",
        strike: "24000",
        optionType: "CE",
        ltp: 180.5,
        volume: 900,
        oi: 12000,
        bid: 180,
        ask: 181,
        broker: "kotak",
        receivedAt: "2027-01-01T10:00:00.000Z",
      },
    ]);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { token: "view-tok", sid: "view-sid", status: "success" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              token: "trade-tok",
              sid: "trade-sid",
              baseUrl: "https://gw-napi.kotaksecurities.com",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const adapter = new KotakAdapter();
    const grant = await adapter.connect(
      {
        consumer_key: "ck-123",
        mobile_number: "9876543210",
        ucc: "19MXF",
        mpin: "123456",
      },
      { totp: "654321" },
    );

    expect(grant.brokerClientId).toBe("19MXF");
    expect(grant.accessToken).toBe("trade-tok");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("/login/1.0/tradeApiLogin");
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("/login/1.0/tradeApiValidate");
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toContain("+919876543210");

    const { wss, url } = await startWsServer();
    const messages: unknown[] = [];

    wss.on("connection", (ws) => {
      ws.on("message", (msg) => {
        const parsed = JSON.parse(msg.toString());
        messages.push(parsed);
        if (parsed.type === "mws") {
          ws.send(JSON.stringify({ tk: "123456", ltp: 185.25, v: 400, oi: 77000 }));
        }
      });
    });

    const tick = await waitFor<Omit<OptionTick, "sequence">>((resolve) => {
      const feed = adapter.createMarketFeed(
        {
          ...SAMPLE_SESSION,
          broker: "kotak",
          brokerAccountId: "kotak-acct-1",
          brokerClientId: "19MXF",
          accessToken: "trade-tok",
        },
        { wsUrl: url, reconnect: false, onTick: (t) => resolve(t) },
      );
      void (async () => {
        await feed.connect();
        await feed.subscribeOptions([SAMPLE_TARGET]);
        setTimeout(() => void adapter.disconnect({ ...SAMPLE_SESSION, broker: "kotak", brokerAccountId: "kotak-acct-1", brokerClientId: "19MXF", accessToken: "trade-tok" }), 50);
      })();
    });

    expect(messages[0]).toEqual({
      type: "cn",
      Authorization: "trade-tok",
      Sid: "trade-sid",
      src: "WEB",
    });
    expect(messages[1]).toEqual({
      type: "mws",
      scrips: "nse_fo|123456",
      channelnum: 1,
    });
    expect(tick).toMatchObject({ ltp: 185.25, volume: 400, oi: 77000, broker: "kotak" });

    // Confirm direct constructor requires sid when not using combined format
    expect(
      () => new KotakMarketFeed({ ...SAMPLE_SESSION, broker: "kotak", accessToken: "no-sid" }),
    ).toThrow("sid is required");

    await new Promise<void>((resolve) => wss.close(() => resolve()));
  });
});
