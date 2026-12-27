import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { env } from "../config/db.js";
import { protect } from "../middleware/authMiddleware.js";
import { loginUser, logoutSession, registerUser } from "../services/authService.js";
import { ok } from "../utils/response.js";

export { protect };

const registerSchema = z.object({
  username: z.string().trim().min(2).max(150),
  email: z.string().trim().toLowerCase().email().max(255),
  mobile_number: z.string().trim().min(8).max(20),
  password: z.string().min(env.PASSWORD_MIN_LENGTH).max(128),
});

const loginSchema = z
  .object({
    username: z.string().trim().min(1).max(255).optional(),
    email: z.string().trim().min(1).max(255).optional(),
    identifier: z.string().trim().min(1).max(255).optional(),
    password: z.string().min(1).max(128),
  })
  .refine((data) => Boolean(data.username || data.email || data.identifier), {
    message: "Username or email is required",
    path: ["username"],
  });

export const register = async (request: FastifyRequest, reply: FastifyReply) => {
  const body = registerSchema.parse(request.body);
  const data = await registerUser(body);
  reply.code(201);
  return ok("Registration successful", data);
};

export const login = async (request: FastifyRequest) => {
  const body = loginSchema.parse(request.body);
  const identifier = (body.username ?? body.email ?? body.identifier)!;
  const data = await loginUser({ identifier, password: body.password });
  return ok("Login successful", data);
};

export const logout = async (request: FastifyRequest) => {
  const data = await logoutSession(request.auth!.sessionId);
  return ok("Logged out successfully", data);
};
