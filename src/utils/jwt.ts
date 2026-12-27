import { SignJWT, jwtVerify } from "jose";
import type { AppEnv } from "../config/env.js";
import { UnauthorizedError } from "./appError.js";

export interface SessionTokenPayload {
  userId: string;
  sessionId: string;
  role: "customer" | "admin";
}

function secretBytes(env: AppEnv): Uint8Array {
  return new TextEncoder().encode(env.JWT_SECRET);
}

export async function signSessionToken(
  env: AppEnv,
  payload: SessionTokenPayload,
  expiresAt: Date,
): Promise<string> {
  return new SignJWT({ sid: payload.sessionId, role: payload.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secretBytes(env));
}

export async function verifySessionToken(
  env: AppEnv,
  token: string,
): Promise<SessionTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, secretBytes(env), {
      algorithms: ["HS256"],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });
    const userId = payload.sub;
    const sessionId = typeof payload.sid === "string" ? payload.sid : "";
    const role = payload.role === "admin" ? "admin" : payload.role === "customer" ? "customer" : null;
    if (!userId || !sessionId || !role) {
      throw new UnauthorizedError("Invalid access token", "INVALID_TOKEN");
    }
    return { userId, sessionId, role };
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    throw new UnauthorizedError("Invalid or expired access token", "INVALID_TOKEN");
  }
}
