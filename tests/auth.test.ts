import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import * as dbConfig from "../src/config/db.js";
import * as redisConfig from "../src/config/redis.js";
import * as authService from "../src/services/authService.js";
import * as userService from "../src/services/userService.js";
import * as jwtUtils from "../src/utils/jwt.js";

function mockActiveSession() {
  vi.spyOn(jwtUtils, "verifySessionToken").mockResolvedValue({
    userId: "1",
    sessionId: "00000000-0000-0000-0000-000000000001",
    role: "customer",
  });
  const limit = vi.fn().mockResolvedValue([
    {
      sessionId: "00000000-0000-0000-0000-000000000001",
      userId: 1n,
      role: "customer",
      email: "bhagya@example.com",
      username: "bhagya",
      isActive: true,
      expiresAt: new Date(Date.now() + 60_000),
    },
  ]);
  const where = vi.fn().mockReturnValue({ limit });
  const innerJoin = vi.fn().mockReturnValue({ where });
  const from = vi.fn().mockReturnValue({ innerJoin });
  vi.spyOn(dbConfig.db, "select").mockReturnValue({ from } as never);
}

describe("Auth & user contract updates", () => {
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

  it("registers with username and omits role/is_active from response", async () => {
    const spy = vi.spyOn(authService, "registerUser").mockResolvedValue({
      id: "1",
      username: "bhagya",
      email: "bhagya@example.com",
      mobile_number: "9876543210",
      created_at: "2026-12-27T00:00:00.000Z",
    });

    const badRes = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        full_name: "Bhagya",
        email: "bhagya@example.com",
        mobile_number: "9876543210",
        password: "StrongPassword123!",
      },
    });
    expect(badRes.statusCode).toBe(422);

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        username: "bhagya",
        email: "bhagya@example.com",
        mobile_number: "9876543210",
        password: "StrongPassword123!",
      },
    });
    expect(res.statusCode).toBe(201);
    expect(spy).toHaveBeenCalledWith({
      username: "bhagya",
      email: "bhagya@example.com",
      mobile_number: "9876543210",
      password: "StrongPassword123!",
    });
    const data = res.json().data;
    expect(data).toEqual({
      id: "1",
      username: "bhagya",
      email: "bhagya@example.com",
      mobile_number: "9876543210",
      created_at: "2026-12-27T00:00:00.000Z",
    });
    expect(data).not.toHaveProperty("role");
    expect(data).not.toHaveProperty("is_active");
    expect(data).not.toHaveProperty("full_name");
  });

  it("accepts username, email, or identifier on login and omits extra response fields", async () => {
    const spy = vi.spyOn(authService, "loginUser").mockResolvedValue({
      access_token: "jwt-token",
      user: {
        id: "1",
        username: "bhagya",
        email: "bhagya@example.com",
      },
    });

    for (const payload of [
      { username: "bhagya", password: "secret" },
      { email: "bhagya@example.com", password: "secret" },
      { identifier: "bhagya", password: "secret" },
    ]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload,
      });
      expect(res.statusCode).toBe(200);
      const data = res.json().data;
      expect(data).toEqual({
        access_token: "jwt-token",
        user: {
          id: "1",
          username: "bhagya",
          email: "bhagya@example.com",
        },
      });
      expect(data).not.toHaveProperty("token_type");
      expect(data).not.toHaveProperty("expires_at");
      expect(data.user).not.toHaveProperty("role");
      expect(data.user).not.toHaveProperty("is_active");
      expect(data.user).not.toHaveProperty("isActive");
    }

    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenNthCalledWith(1, { identifier: "bhagya", password: "secret" });
    expect(spy).toHaveBeenNthCalledWith(2, {
      identifier: "bhagya@example.com",
      password: "secret",
    });
    expect(spy).toHaveBeenNthCalledWith(3, { identifier: "bhagya", password: "secret" });
  });

  it("handles POST /api/auth/logout with empty JSON body without 500 error", async () => {
    mockActiveSession();
    const logoutSpy = vi
      .spyOn(authService, "logoutSession")
      .mockResolvedValue({ logged_out: true });

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: {
        authorization: "Bearer valid-token",
        "content-type": "application/json",
      },
      payload: "",
    });

    expect(res.statusCode).toBe(200);
    expect(logoutSpy).toHaveBeenCalledWith("00000000-0000-0000-0000-000000000001");
    expect(res.json()).toEqual({
      success: true,
      message: "Logged out successfully",
      data: { logged_out: true },
    });
  });

  it("returns 400 (not 500) on malformed JSON body", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "content-type": "application/json" },
      payload: "{bad json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("INVALID_JSON");
  });

  it("removes /me routes and serves /api/users and /api/users/profile without role/is_active", async () => {
    mockActiveSession();
    vi.spyOn(userService, "listAllUsers").mockResolvedValue([
      {
        id: "1",
        username: "bhagya",
        email: "bhagya@example.com",
        mobile_number: "9876543210",
        last_login_at: null,
        created_at: "2026-12-27T00:00:00.000Z",
      },
    ]);
    vi.spyOn(userService, "getUserProfile").mockResolvedValue({
      id: "1",
      username: "bhagya",
      email: "bhagya@example.com",
      mobile_number: "9876543210",
      last_login_at: null,
      created_at: "2026-12-27T00:00:00.000Z",
    });
    const updateSpy = vi.spyOn(userService, "updateUserProfile").mockResolvedValue({
      id: "1",
      username: "bhagya_new",
      email: "bhagya@example.com",
      mobile_number: "9876543210",
    });

    const oldAuthMeRes = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: "Bearer valid-token" },
    });
    expect(oldAuthMeRes.statusCode).toBe(404);

    const oldUserMeRes = await app.inject({
      method: "GET",
      url: "/api/users/me",
      headers: { authorization: "Bearer valid-token" },
    });
    expect(oldUserMeRes.statusCode).toBe(404);

    const allUsersRes = await app.inject({
      method: "GET",
      url: "/api/users",
      headers: { authorization: "Bearer valid-token" },
    });
    expect(allUsersRes.statusCode).toBe(200);
    expect(allUsersRes.json().data).toEqual([
      {
        id: "1",
        username: "bhagya",
        email: "bhagya@example.com",
        mobile_number: "9876543210",
        last_login_at: null,
        created_at: "2026-12-27T00:00:00.000Z",
      },
    ]);
    expect(allUsersRes.json().data[0]).not.toHaveProperty("role");
    expect(allUsersRes.json().data[0]).not.toHaveProperty("is_active");
    expect(allUsersRes.json().data[0]).not.toHaveProperty("password_hash");

    const profileRes = await app.inject({
      method: "GET",
      url: "/api/users/profile",
      headers: { authorization: "Bearer valid-token" },
    });
    expect(profileRes.statusCode).toBe(200);
    expect(profileRes.json().data).not.toHaveProperty("role");
    expect(profileRes.json().data).not.toHaveProperty("is_active");

    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/users/profile",
      headers: { authorization: "Bearer valid-token" },
      payload: { username: "bhagya_new" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(1n, { username: "bhagya_new" });
    expect(patchRes.json().data).not.toHaveProperty("role");
  });
});
