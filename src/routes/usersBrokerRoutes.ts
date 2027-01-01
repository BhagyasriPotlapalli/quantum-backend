import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as brokerController from "../controllers/brokerController.js";

const usersBrokerRouter: FastifyPluginAsync = async (app) => {
  app.get("/details", { preHandler: authController.protect }, brokerController.getUserBrokers);
};

export default usersBrokerRouter;
