import "dotenv/config";
import { z } from "zod";

const booleanString = z
  .union([z.boolean(), z.string()])
  .transform((value) => {
    if (typeof value === "boolean") return value;
    return value.trim().toLowerCase() === "true" || value.trim() === "1";
  });

const freezeLimitsSchema = z
  .string()
  .default('{"NIFTY":1800,"BANKNIFTY":600,"SENSEX":1000}')
  .transform((raw, ctx) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      const record = z.record(z.string().min(1), z.number().int().positive()).parse(parsed);
      return Object.fromEntries(
        Object.entries(record).map(([key, value]) => [key.toUpperCase(), value]),
      );
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ORDER_EXCHANGE_FREEZE_LIMITS must be a valid JSON object of positive integers",
      });
      return z.NEVER;
    }
  });

const envSchema = z.object({
  APP_NAME: z.string().min(1).default("Quantam Puls"),
  APP_VERSION: z.string().min(1).default("0.1.0"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_HOST: z.string().min(1).default("127.0.0.1"),
  APP_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  API_PREFIX: z.string().startsWith("/").default("/api"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // PostgreSQL (Neon now, AWS RDS in production)
  DATABASE_URL: z.string().default(""),
  DB_SSL_MODE: z.enum(["disable", "require", "verify-full"]).default("disable"),
  DB_SSL_CA_PATH: z.string().default(""),
  DB_POOL_MIN: z.coerce.number().int().min(0).default(2),
  DB_POOL_MAX: z.coerce.number().int().min(1).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),

  // Redis
  REDIS_URL: z.string().default("redis://127.0.0.1:6379/0"),
  REDIS_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
  REDIS_DEFAULT_TTL_SECONDS: z.coerce.number().int().min(1).default(300),

  // Event Bus (redis now; kafka in future)
  EVENT_BUS: z.enum(["redis", "kafka"]).default("redis"),
  KAFKA_BROKERS: z.string().default(""),
  KAFKA_CLIENT_ID: z.string().default("quantam-puls-api"),

  // Auth & Security
  JWT_SECRET: z.string().min(1).default("dev-only-insecure-secret-change-in-production-32chars"),
  JWT_ISSUER: z.string().min(1).default("quantam-puls"),
  JWT_AUDIENCE: z.string().min(1).default("quantam-puls-api"),
  SESSION_TIMEZONE: z.string().min(1).default("Asia/Kolkata"),
  SESSION_EXPIRY_HOUR: z.coerce.number().int().min(0).max(23).default(2),
  SESSION_EXPIRY_MINUTE: z.coerce.number().int().min(0).max(59).default(0),
  ENCRYPTION_KEY: z.string().default(""),

  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).default(12),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  LOGIN_RATE_LIMIT_MINUTES: z.coerce.number().int().min(1).default(15),
  BROKER_LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  BROKER_LOGIN_WINDOW_MINUTES: z.coerce.number().int().min(1).default(15),

  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173,http://127.0.0.1:5173")
    .transform((raw) =>
      raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  CORS_ALLOW_CREDENTIALS: booleanString.default(true),

  // Trading & Option Chain
  TRADING_MODE: z.enum(["paper", "live"]).default("paper"),
  PAPER_WALLET_INITIAL_BALANCE: z.string().default("500000.00"),
  ORDER_EXCHANGE_FREEZE_LIMITS: freezeLimitsSchema,
  ORDER_MAX_SLICING_LEGS: z.coerce.number().int().min(1).default(100),
  OPTION_IV_RISK_FREE_RATE: z.coerce.number().finite().default(0.1),
  OPTION_CHAIN_FLUSH_MS: z.coerce.number().int().min(10).default(100),
  OPTION_CHAIN_MAX_CONTRACTS: z.coerce.number().int().min(1).default(3000),

  // WebSocket Gateway
  WS_AUTH_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10000),
  WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).default(30000),
  WS_MAX_MESSAGE_BYTES: z.coerce.number().int().min(1024).default(65536),
  WS_MAX_SUBSCRIPTIONS_PER_CONNECTION: z.coerce.number().int().min(1).default(200),
  WS_MAX_CONNECTIONS_PER_USER: z.coerce.number().int().min(1).default(64),

  // Brokers
  BROKER_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).default(15000),
  KOTAK_AUTH_BASE_URL: z.string().default("https://mis.kotaksecurities.com"),
  ASHLAR_BASE_URL: z.string().default("https://app.ashlarindia.com"),
  ZERODHA_FRONTEND_REDIRECT_URL: z.string().default("http://localhost:5173/brokers"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const env = envSchema.parse(source);
  if (env.NODE_ENV === "production") {
    if (!env.DATABASE_URL) {
      throw new Error("DATABASE_URL is required in production");
    }
    if (env.JWT_SECRET.length < 32) {
      throw new Error("JWT_SECRET must be at least 32 characters in production");
    }
    if (!env.ENCRYPTION_KEY) {
      throw new Error("ENCRYPTION_KEY is required in production");
    }
  }
  return env;
}
