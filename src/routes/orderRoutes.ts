import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as orderController from "../controllers/orderController.js";

const orderRouter: FastifyPluginAsync = async (app) => {
  app.get(
    "/split/calculate",
    { preHandler: authController.protect },
    orderController.calculateSplit,
  );
  app.post("/split/place", { preHandler: authController.protect }, orderController.placeSplit);
};

export default orderRouter;
