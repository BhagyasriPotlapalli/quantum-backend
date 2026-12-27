import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as walletController from "../controllers/walletController.js";

const walletRouter: FastifyPluginAsync = async (app) => {
  app.get("/", { preHandler: authController.protect }, walletController.getWallet);
};

export default walletRouter;
