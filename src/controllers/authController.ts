import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { env } from "../config/db.js";
import { protect } from "../middleware/authMiddleware.js";
import { loginUser, logoutSession, registerUser } from "../services/authService.js";
import { ok } from "../utils/response.js";

export { protect };

const registerSchema = z.object({
  full_name: z.string().trim().min(2).max(150),
  email: z.string().trim().toLowerCase().email().max(255),
  mobile_number: z.string().trim().min(8).max(20),
  password: z.string().min(env.PASSWORD_MIN_LENGTH).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1).max(128),
});

export const register = async (request: FastifyRequest, reply: FastifyReply) => {
  const body = registerSchema.parse(request.body);
  const data = await registerUser(body);
  reply.code(201);
  return ok("Registration successful", data);
};

export const login = async (request: FastifyRequest) => {
  const body = loginSchema.parse(request.body);
  const data = await loginUser(body);
  return ok("Login successful", data);
};

export const logout = async (request: FastifyRequest) => {
  const data = await logoutSession(request.auth!.sessionId);
  return ok("Logged out successfully", data);
};

export const me = async (request: FastifyRequest) => {
  const auth = request.auth!;
  return ok("Authenticated user", {
    id: auth.userId,
    full_name: auth.fullName,
    email: auth.email,
    role: auth.role,
    session_id: auth.sessionId,
  });
};
