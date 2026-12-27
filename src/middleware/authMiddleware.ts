import { and, eq, gt, isNull } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import { db, env } from "../config/db.js";
import { RedisKeys } from "../config/keys.js";
import { redisClient } from "../config/redis.js";
import { users } from "../models/userModel.js";
import { userSessions } from "../models/userSessionModel.js";
import { UnauthorizedError } from "../utils/appError.js";
import { type SessionTokenPayload, verifySessionToken } from "../utils/jwt.js";

export interface AuthenticatedContext extends SessionTokenPayload {
  email: string;
  username: string;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthenticatedContext;
  }
}

export async function validateActiveSession(token: string): Promise<AuthenticatedContext> {
  const payload = await verifySessionToken(env, token);

  if (redisClient.status === "ready") {
    try {
      const cached = await redisClient.get(RedisKeys.session(payload.sessionId));
      if (cached) {
        const parsed = JSON.parse(cached) as AuthenticatedContext;
        if (parsed.username) {
          return parsed;
        }
      }
    } catch {
      // Fall through to authoritative PostgreSQL lookup
    }
  }

  const now = new Date();
  const rows = await db
    .select({
      sessionId: userSessions.id,
      userId: users.id,
      role: users.role,
      email: users.email,
      username: users.username,
      isActive: users.isActive,
      expiresAt: userSessions.expiresAt,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(
      and(
        eq(userSessions.id, payload.sessionId),
        eq(userSessions.userId, BigInt(payload.userId)),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, now),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) {
    throw new UnauthorizedError("Session expired or revoked", "SESSION_EXPIRED");
  }

  const context: AuthenticatedContext = {
    userId: row.userId.toString(),
    sessionId: row.sessionId,
    role: row.role,
    email: row.email,
    username: row.username,
  };

  if (redisClient.status === "ready") {
    const ttlSeconds = Math.max(
      1,
      Math.min(
        env.REDIS_DEFAULT_TTL_SECONDS,
        Math.floor((row.expiresAt.getTime() - now.getTime()) / 1000),
      ),
    );
    await redisClient
      .set(RedisKeys.session(payload.sessionId), JSON.stringify(context), "EX", ttlSeconds)
      .catch(() => {});
  }

  return context;
}

export async function protect(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing bearer token", "MISSING_TOKEN");
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    throw new UnauthorizedError("Missing bearer token", "MISSING_TOKEN");
  }
  request.auth = await validateActiveSession(token);
}
