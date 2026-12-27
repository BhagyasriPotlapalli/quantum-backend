import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { getUserProfile, updateUserProfile } from "../services/userService.js";
import { ok } from "../utils/response.js";

const updateProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(150).optional(),
  mobile_number: z.string().trim().min(8).max(20).optional(),
});

export const getMe = async (request: FastifyRequest) => {
  const data = await getUserProfile(BigInt(request.auth!.userId));
  return ok("User profile loaded", data);
};

export const updateMe = async (request: FastifyRequest) => {
  const body = updateProfileSchema.parse(request.body);
  const data = await updateUserProfile(BigInt(request.auth!.userId), body);
  return ok("User profile updated", data);
};
