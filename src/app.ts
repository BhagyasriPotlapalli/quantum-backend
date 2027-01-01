import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { closeDatabase, env } from "./config/db.js";
import { buildLoggerOptions } from "./config/logger.js";
import { closeRedis } from "./config/redis.js";
import { eventPublisher } from "./events/index.js";
import { registerErrorHandlers } from "./middleware/errorMiddleware.js";
import { marketGateway } from "./socket/socket.js";

// Route imports
import authRouter from "./routes/authRoutes.js";
import brokerRouter from "./routes/brokerRoutes.js";
import healthRouter from "./routes/healthRoutes.js";
import instrumentRouter from "./routes/instrumentRoutes.js";
import orderRouter from "./routes/orderRoutes.js";
import riskRouter from "./routes/riskRoutes.js";
import socketRouter from "./routes/socketRoutes.js";
import userRouter from "./routes/userRoutes.js";
import usersBrokerRouter from "./routes/usersBrokerRoutes.js";
import walletRouter from "./routes/walletRoutes.js";

export async function createApp() {
  const app = Fastify({
    logger: buildLoggerOptions(env),
    trustProxy: true,
    bodyLimit: 1_048_576,
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: env.CORS_ALLOW_CREDENTIALS,
  });
  await app.register(websocket, {
    options: { maxPayload: env.WS_MAX_MESSAGE_BYTES },
  });

  // Allow empty bodies when clients send Content-Type: application/json (e.g. POST /api/auth/logout)
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    const raw = typeof body === "string" ? body.trim() : "";
    if (!raw) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      const parseErr = err as Error & { statusCode?: number; code?: string };
      parseErr.statusCode = 400;
      parseErr.code = "INVALID_JSON";
      done(parseErr, undefined);
    }
  });

  registerErrorHandlers(app);
  marketGateway.start();

  // Root check (prevents 404 on Render default HEAD / probes)
  app.get("/", async () => ({
    success: true,
    message: "Quantam Puls API is running",
    health: `${env.API_PREFIX}/health`,
  }));

  // First-half URL prefixes (remaining paths live in src/routes/*Routes.ts)
  const api = env.API_PREFIX;
  await app.register(healthRouter, { prefix: api });
  await app.register(authRouter, { prefix: `${api}/auth` });
  await app.register(userRouter, { prefix: `${api}/users` });
  await app.register(usersBrokerRouter, { prefix: `${api}/usersbrokers` });
  await app.register(brokerRouter, { prefix: `${api}/brokers` });
  await app.register(instrumentRouter, { prefix: `${api}/instruments` });
  await app.register(riskRouter, { prefix: `${api}/risk` });
  await app.register(walletRouter, { prefix: `${api}/wallet` });
  await app.register(orderRouter, { prefix: `${api}/orders` });
  await app.register(socketRouter, { prefix: "/ws" });

  app.addHook("onClose", async () => {
    marketGateway.stop();
    await eventPublisher.close();
    await closeRedis();
    await closeDatabase();
  });

  return app;
}

export default createApp;
