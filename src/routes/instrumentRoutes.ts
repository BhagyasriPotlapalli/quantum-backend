import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as instrumentController from "../controllers/instrumentController.js";

const instrumentRouter: FastifyPluginAsync = async (app) => {
  app.get("/expiries", { preHandler: authController.protect }, instrumentController.getExpiries);
  app.get("/strikes", { preHandler: authController.protect }, instrumentController.getStrikes);
};

export default instrumentRouter;
