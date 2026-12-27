import type { FastifyServerOptions } from "fastify";
import type { AppEnv } from "./env.js";

export function buildLoggerOptions(env: AppEnv): FastifyServerOptions["logger"] {
  return {
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "password",
        "credentials",
        "access_token",
        "api_secret",
        "mpin",
        "totp",
      ],
      censor: "[REDACTED]",
    },
    base: {
      service: env.APP_NAME,
      env: env.NODE_ENV,
    },
  };
}
