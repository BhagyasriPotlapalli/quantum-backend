import type { FastifyPluginAsync } from "fastify";
import * as authController from "../controllers/authController.js";

const authRouter: FastifyPluginAsync = async (app) => {
  app.post("/register", authController.register);
  app.post("/login", authController.login);
  app.post("/logout", { preHandler: authController.protect }, authController.logout);
  app.get("/me", { preHandler: authController.protect }, authController.me);
};

export default authRouter;
