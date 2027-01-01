import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as brokerController from "../controllers/brokerController.js";

const brokerRouter: FastifyPluginAsync = async (app) => {
  // Reference broker connection endpoints
  app.get("/metadata", { preHandler: authController.protect }, brokerController.getMetadata);
  app.post("/create", { preHandler: authController.protect }, brokerController.createBroker);
  app.post(
    "/defaultbroker",
    { preHandler: authController.protect },
    brokerController.setDefaultByBrokerId,
  );
  app.post(
    "/defaultbroker/:brokerId",
    { preHandler: authController.protect },
    brokerController.setDefaultByBrokerId,
  );
  app.delete(
    "/delete",
    { preHandler: authController.protect },
    brokerController.deleteByBrokerId,
  );
  app.delete(
    "/delete/:brokerId",
    { preHandler: authController.protect },
    brokerController.deleteByBrokerId,
  );
  app.put(
    "/update",
    { preHandler: authController.protect },
    brokerController.updateByBrokerId,
  );
  app.put(
    "/update/:brokerId",
    { preHandler: authController.protect },
    brokerController.updateByBrokerId,
  );

  // Existing broker account endpoints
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
