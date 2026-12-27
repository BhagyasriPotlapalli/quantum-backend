import { randomUUID } from "node:crypto";
import { eq, or } from "drizzle-orm";
import { db, env } from "../config/db.js";
import { RedisKeys } from "../config/keys.js";
import { redisClient } from "../config/redis.js";
import { paperWallets } from "../models/paperWalletModel.js";
import { users } from "../models/userModel.js";
import { userSessions } from "../models/userSessionModel.js";
import { ConflictError, TooManyRequestsError, UnauthorizedError } from "../utils/appError.js";
import { hashPassword, verifyPassword } from "../utils/crypto.js";
import { signSessionToken } from "../utils/jwt.js";
import { nextDailySessionExpiry } from "../utils/time.js";

export async function registerUser(input: {
  username: string;
  email: string;
  mobile_number: string;
  password: string;
}) {
  const passwordHash = await hashPassword(input.password);
  const existing = await db
    .select({ id: users.id, email: users.email, username: users.username })
    .from(users)
    .where(or(eq(users.email, input.email), eq(users.username, input.username)))
    .limit(1);

  if (existing.length > 0) {
    if (existing[0]!.email === input.email) {
      throw new ConflictError("An account with this email already exists", "EMAIL_EXISTS");
    }
    throw new ConflictError("An account with this username already exists", "USERNAME_EXISTS");
  }

  const created = await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        username: input.username,
        email: input.email,
        mobileNumber: input.mobile_number,
        passwordHash,
        role: "customer",
      })
      .returning({
        id: users.id,
        username: users.username,
        email: users.email,
        mobileNumber: users.mobileNumber,
        createdAt: users.createdAt,
      });

    if (!user) throw new Error("Failed to create user");

    await tx.insert(paperWallets).values({
      userId: user.id,
      availableBalance: env.PAPER_WALLET_INITIAL_BALANCE,
      reservedBalance: "0.00",
    });

    return user;
  });

  return {
    id: created.id.toString(),
    username: created.username,
    email: created.email,
    mobile_number: created.mobileNumber,
    created_at: created.createdAt.toISOString(),
  };
}

export async function loginUser(input: { identifier: string; password: string }) {
  const trimmedIdentifier = input.identifier.trim();
  const normalizedIdentifier = trimmedIdentifier.toLowerCase();
  const limitKey = RedisKeys.loginAttempts(normalizedIdentifier);

  if (redisClient.status === "ready") {
    const attempts = Number((await redisClient.get(limitKey)) ?? "0");
    if (attempts >= env.LOGIN_MAX_ATTEMPTS) {
      throw new TooManyRequestsError(
        "Too many login attempts. Please try again later.",
        "LOGIN_RATE_LIMITED",
      );
    }
  }

  const [user] = await db
    .select()
    .from(users)
    .where(or(eq(users.email, normalizedIdentifier), eq(users.username, trimmedIdentifier)))
    .limit(1);
  const valid = user ? await verifyPassword(input.password, user.passwordHash) : false;

  if (!user || !valid || !user.isActive) {
    if (redisClient.status === "ready") {
      const count = await redisClient.incr(limitKey);
      if (count === 1) {
        await redisClient.expire(limitKey, env.LOGIN_RATE_LIMIT_MINUTES * 60);
      }
    }
    throw new UnauthorizedError("Invalid username/email or password", "INVALID_CREDENTIALS");
  }

  if (redisClient.status === "ready") {
    await redisClient.del(limitKey).catch(() => {});
  }

  const now = new Date();
  const expiresAt = nextDailySessionExpiry(
    now,
    env.SESSION_EXPIRY_HOUR,
    env.SESSION_EXPIRY_MINUTE,
    env.SESSION_TIMEZONE,
  );
  const sessionId = randomUUID();

  await db.transaction(async (tx) => {
    await tx.insert(userSessions).values({ id: sessionId, userId: user.id, expiresAt });
    await tx.update(users).set({ lastLoginAt: now, updatedAt: now }).where(eq(users.id, user.id));
  });

  const accessToken = await signSessionToken(
    env,
    { userId: user.id.toString(), sessionId, role: user.role },
    expiresAt,
  );

  if (redisClient.status === "ready") {
    const ttlSeconds = Math.max(
      1,
      Math.min(
        env.REDIS_DEFAULT_TTL_SECONDS,
        Math.floor((expiresAt.getTime() - now.getTime()) / 1000),
      ),
    );
    await redisClient
      .set(
        RedisKeys.session(sessionId),
        JSON.stringify({
          userId: user.id.toString(),
          sessionId,
          role: user.role,
          email: user.email,
          username: user.username,
        }),
        "EX",
        ttlSeconds,
      )
      .catch(() => {});
  }

  return {
    access_token: accessToken,
    user: {
      id: user.id.toString(),
      username: user.username,
      email: user.email,
    },
  };
}

export async function logoutSession(sessionId: string) {
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.id, sessionId));

  if (redisClient.status === "ready") {
    await redisClient.del(RedisKeys.session(sessionId)).catch(() => {});
  }
  return { logged_out: true };
}
