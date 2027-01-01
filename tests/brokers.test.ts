import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import * as dbConfig from "../src/config/db.js";
import * as redisConfig from "../src/config/redis.js";
import * as brokerService from "../src/services/brokerService.js";
import * as jwtUtils from "../src/utils/jwt.js";

function mockActiveSession() {
  vi.spyOn(jwtUtils, "verifySessionToken").mockResolvedValue({
    userId: "29326832",
    sessionId: "00000000-0000-0000-0000-000000000001",
    role: "customer",
  });
  const limit = vi.fn().mockResolvedValue([
    {
      sessionId: "00000000-0000-0000-0000-000000000001",
      userId: 29326832n,
      role: "customer",
      email: "trader@example.com",
      username: "trader",
      isActive: true,
      expiresAt: new Date(Date.now() + 60_000),
    },
  ]);
  const where = vi.fn().mockReturnValue({ limit });
  const innerJoin = vi.fn().mockReturnValue({ where });
  const from = vi.fn().mockReturnValue({ innerJoin });
  vi.spyOn(dbConfig.db, "select").mockReturnValue({ from } as never);
}

const AUTH_HEADERS = { authorization: "Bearer valid-token" };

describe("Broker connection APIs", () => {
  let app: Awaited<ReturnType<typeof createApp>>;

  beforeAll(async () => {
    vi.spyOn(dbConfig, "closeDatabase").mockResolvedValue();
    vi.spyOn(redisConfig, "closeRedis").mockResolvedValue();
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("protects all broker connection routes with bearer auth", async () => {
    expect((await app.inject({ method: "GET", url: "/api/brokers/metadata" })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/api/usersbrokers/details" })).statusCode,
    ).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/brokers/create" })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "POST", url: "/api/brokers/defaultbroker?brokerId=1" }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "DELETE", url: "/api/brokers/delete?brokerId=1" })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "PUT", url: "/api/brokers/update?brokerId=1" })).statusCode,
    ).toBe(401);
  });

  it("returns brokers metadata with error_code null and Ashlar XTS fields", async () => {
    mockActiveSession();
    vi.spyOn(brokerService, "getBrokersMetadata").mockResolvedValue({
      brokers: [
        {
          id: 1,
          internal_broker_id: 1001,
          broker_name: "Kotak",
          broker_logo_url: null,
          user_id: 29326832,
          broker_data: { consumer_key: "", mobile_number: "", ucc: "" },
          is_session_active: false,
          is_deleted: false,
          is_default_broker: true,
          created_date: null,
          updated_date: null,
          created_by: 29326832,
          updated_by: 29326832,
        },
        {
          id: 4,
          internal_broker_id: 1004,
          broker_name: "Ashlar",
          broker_logo_url: null,
          user_id: 29326832,
          broker_data: {
            client_id: "",
            interactive_api_key: "",
            interactive_api_secret: "",
            market_api_key: "",
            market_api_secret: "",
          },
          is_session_active: false,
          is_deleted: false,
          is_default_broker: false,
          created_date: null,
          updated_date: null,
          created_by: 29326832,
          updated_by: 29326832,
        },
      ],
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/brokers/metadata",
      headers: AUTH_HEADERS,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      error_code: null,
      success: true,
      message: "Brokers retrieved successfully.",
      data: {
        brokers: [
          expect.objectContaining({ internal_broker_id: 1001, broker_name: "Kotak" }),
          expect.objectContaining({
            internal_broker_id: 1004,
            broker_name: "Ashlar",
            broker_data: {
              client_id: "",
              interactive_api_key: "",
              interactive_api_secret: "",
              market_api_key: "",
              market_api_secret: "",
            },
          }),
        ],
      },
    });
  });

  it("returns user broker details under /api/usersbrokers/details", async () => {
    mockActiveSession();
    vi.spyOn(brokerService, "getUserBrokersDetails").mockResolvedValue({
      brokers: [
        {
          id: 1,
          internal_broker_id: 1002,
          broker_name: "Dhan",
          broker_data: { broker_id: "1115441534" },
          broker_status: "connected",
          is_session_active: true,
          is_default_broker: true,
          market_data_status: "inactive",
          is_deleted: false,
          created_date: "2026-12-26T11:32:00.000Z",
          updated_date: "2026-12-26T11:32:00.000Z",
          created_by: 29326832,
          updated_by: 29326832,
        },
      ],
    });

    const res = await app.inject({
      method: "GET",
      url: "/api/usersbrokers/details",
      headers: AUTH_HEADERS,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      error_code: null,
      success: true,
      message: "Broker accounts fetched successfully",
    });
  });

  it("creates, updates, sets default, and deletes broker accounts", async () => {
    mockActiveSession();
    const createSpy = vi.spyOn(brokerService, "createBrokerFromPayload").mockResolvedValue({
      id: "1",
      internal_broker_id: 1001,
      broker_name: "Kotak",
      broker_id: "AB1234",
      is_default: true,
      created_at: "2026-12-26T11:32:00.000Z",
    });
    const defaultSpy = vi.spyOn(brokerService, "setDefaultBroker").mockResolvedValue({
      brokerId: "1",
      broker_name: "Dhan",
      is_default: true,
    });
    const updateSpy = vi.spyOn(brokerService, "updateBroker").mockResolvedValue({
      brokerId: "1",
      internal_broker_id: 1002,
      broker_name: "Dhan",
      broker_id: "1115441534",
      is_default: true,
      updated_at: "2026-12-26T11:35:00.000Z",
    });
    const deleteSpy = vi.spyOn(brokerService, "deleteBroker").mockResolvedValue({
      brokerId: "1",
    });

    const createRes = await app.inject({
      method: "POST",
      url: "/api/brokers/create",
      headers: AUTH_HEADERS,
      payload: {
        user_id: "999",
        broker_name: "Kotak",
        broker_id: "AB1234",
        broker_data: {
          consumer_key: "ck_123",
          mobile_number: "9876543210",
          ucc: "AB1234",
          mpin: "123456",
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    // Must use authenticated user id (29326832n), ignoring spoofed user_id in body
    expect(createSpy).toHaveBeenCalledWith(29326832n, expect.objectContaining({ broker_name: "Kotak" }));

    const defQuery = await app.inject({
      method: "POST",
      url: "/api/brokers/defaultbroker?brokerId=1",
      headers: AUTH_HEADERS,
    });
    expect(defQuery.statusCode).toBe(200);
    expect(defaultSpy).toHaveBeenCalledWith(29326832n, 1n);

    const defParam = await app.inject({
      method: "POST",
      url: "/api/brokers/defaultbroker/1",
      headers: AUTH_HEADERS,
    });
    expect(defParam.statusCode).toBe(200);

    const updRes = await app.inject({
      method: "PUT",
      url: "/api/brokers/update?brokerId=1",
      headers: AUTH_HEADERS,
      payload: { broker_data: { access_token: "new-tok" } },
    });
    expect(updRes.statusCode).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(29326832n, 1n, {
      broker_data: { access_token: "new-tok" },
    });

    const delRes = await app.inject({
      method: "DELETE",
      url: "/api/brokers/delete?brokerId=1",
      headers: AUTH_HEADERS,
    });
    expect(delRes.statusCode).toBe(200);
    expect(deleteSpy).toHaveBeenCalledWith(29326832n, 1n);

    const badRes = await app.inject({
      method: "DELETE",
      url: "/api/brokers/delete?brokerId=abc",
      headers: AUTH_HEADERS,
    });
    expect(badRes.statusCode).toBe(422);
    expect(badRes.json().error.code).toBe("INVALID_BROKER_ID");
  });
});
