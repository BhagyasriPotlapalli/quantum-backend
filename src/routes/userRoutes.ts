import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as userController from "../controllers/userController.js";

const userRouter: FastifyPluginAsync = async (app) => {
  app.get("/me", { preHandler: authController.protect }, userController.getMe);
  app.patch("/me", { preHandler: authController.protect }, userController.updateMe);
};

export default userRouter;
