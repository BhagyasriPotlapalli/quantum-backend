import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";
import * as userController from "../controllers/userController.js";

const userRouter: FastifyPluginAsync = async (app) => {
  app.get("/", { preHandler: authController.protect }, userController.getAllUsers);
  app.get("/profile", { preHandler: authController.protect }, userController.getProfile);
  app.patch("/profile", { preHandler: authController.protect }, userController.updateProfile);
};

export default userRouter;
