import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { calculateOrderSplit, placeOrderSplit } from "../services/orderService.js";
import { ok } from "../utils/response.js";

const calculateSplitQuerySchema = z.object({
  instrument_id: z.string().regex(/^\d+$/),
  total_lots: z.coerce.number().int().positive(),
});

const placeSplitSchema = z.object({
  client_order_id: z.string().trim().min(1).max(64),
  instrument_id: z.string().regex(/^\d+$/),
  lots: z.number().int().positive(),
  limit_price: z.number().positive().optional(),
  legs: z
    .array(
      z.object({
        leg_number: z.number().int().positive(),
        lots: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
});

export const calculateSplit = async (request: FastifyRequest) => {
  const query = calculateSplitQuerySchema.parse(request.query);
  const data = await calculateOrderSplit(BigInt(query.instrument_id), query.total_lots);
  return ok("Order split calculated successfully", data);
};

export const placeSplit = async (request: FastifyRequest, reply: FastifyReply) => {
  const body = placeSplitSchema.parse(request.body);
  const result = await placeOrderSplit(BigInt(request.auth!.userId), body);
  if (!result.replayed) {
    reply.code(201);
  }
  return result.payload;
};
