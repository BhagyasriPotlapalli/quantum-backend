import type { FastifyPluginAsync } from "fastify";
import * as healthController from "../controllers/healthController.js";

const healthRouter: FastifyPluginAsync = async (app) => {
  app.get("/health", healthController.health);
  app.get("/ready", healthController.ready);
};

export default healthRouter;
