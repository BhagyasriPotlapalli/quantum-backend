import type { FastifyReply, FastifyRequest } from "fastify";
import { getHealthStatus, getReadinessStatus } from "../services/healthService.js";
import { ok } from "../utils/response.js";

export const health = async (_request: FastifyRequest, _reply: FastifyReply) => {
  return ok("Application is running", getHealthStatus());
};

export const ready = async (_request: FastifyRequest, reply: FastifyReply) => {
  const result = await getReadinessStatus();
  if (!result.ready) {
    reply.code(503);
  }
  return {
    success: result.ready,
    message: result.ready ? "Application is ready" : "Application is not ready",
    data: result.data,
  };
};
