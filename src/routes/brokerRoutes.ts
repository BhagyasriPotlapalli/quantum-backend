import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as brokerController from "../controllers/brokerController.js";

const brokerRouter: FastifyPluginAsync = async (app) => {
  app.get("/providers", { preHandler: authController.protect }, brokerController.listProviders);
  app.get("/accounts", { preHandler: authController.protect }, brokerController.listAccounts);
  app.post("/accounts", { preHandler: authController.protect }, brokerController.createAccount);
  app.post(
    "/accounts/:accountId/default",
    { preHandler: authController.protect },
    brokerController.setDefault,
  );
  app.delete(
    "/accounts/:accountId",
    { preHandler: authController.protect },
    brokerController.deleteAccount,
  );
};

export default brokerRouter;
