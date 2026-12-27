import type { FastifyPluginAsync } from "fastify";
import { marketGateway } from "../socket/socket.js";

const socketRouter: FastifyPluginAsync = async (app) => {
  app.get("/market", { websocket: true }, (socket) => {
    marketGateway.register(socket);
  });
};

export default socketRouter;
