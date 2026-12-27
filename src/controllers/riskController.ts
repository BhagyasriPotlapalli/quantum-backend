import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { getRiskSettings, upsertRiskSettings } from "../services/riskService.js";
import { ok } from "../utils/response.js";

const modeQuerySchema = z.object({
  mode: z.enum(["PAPER", "LIVE"]).default("PAPER"),
});

const upsertRiskSchema = z
  .object({
    mode: z.enum(["PAPER", "LIVE"]).default("PAPER"),
    lots: z.number().int().positive(),
    stop_loss: z.number().positive(),
    stop_loss_limit_gap: z.number().min(0),
    trailing_stop_loss: z.number().min(0),
    manual_trailing: z.number().positive(),
    target_enabled: z.boolean(),
    target: z.number().min(0),
  })
  .refine((data) => !data.target_enabled || data.target > 0, {
    message: "target must be > 0 when target_enabled is true",
  });

export const getSettings = async (request: FastifyRequest) => {
  const query = modeQuerySchema.parse(request.query);
  const data = await getRiskSettings(BigInt(request.auth!.userId), query.mode);
  return ok("Risk settings loaded", data);
};

export const upsertSettings = async (request: FastifyRequest) => {
  const body = upsertRiskSchema.parse(request.body);
  const data = await upsertRiskSettings(BigInt(request.auth!.userId), body);
  return ok("Risk settings saved", data);
};
