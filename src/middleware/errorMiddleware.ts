import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { AppError } from "../utils/appError.js";
import { fail } from "../utils/response.js";

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      reply.code(422).send(fail("VALIDATION_ERROR", "Invalid request payload", error.flatten()));
      return;
    }
    if (error instanceof AppError) {
      reply.code(error.statusCode).send(fail(error.code, error.message, error.details));
      return;
    }
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ??
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === "23505") {
      reply.code(409).send(fail("UNIQUE_VIOLATION", "A conflicting record already exists"));
      return;
    }
    const fastifyErr = error as { statusCode?: number; code?: string; message?: string };
    if (typeof fastifyErr?.statusCode === "number" && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
      reply.code(fastifyErr.statusCode).send(fail(fastifyErr.code ?? "BAD_REQUEST", fastifyErr.message ?? "Bad request"));
      return;
    }
    request.log.error({ err: error }, "Unhandled server error");
    reply.code(500).send(fail("INTERNAL_SERVER_ERROR", "An unexpected error occurred"));
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send(fail("NOT_FOUND", "Route not found"));
  });
}
