import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as riskController from "../controllers/riskController.js";

const riskRouter: FastifyPluginAsync = async (app) => {
  app.get("/settings", { preHandler: authController.protect }, riskController.getSettings);
  app.put("/settings", { preHandler: authController.protect }, riskController.upsertSettings);
};

export default riskRouter;
